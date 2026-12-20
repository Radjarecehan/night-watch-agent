import { writeFileSync } from "node:fs";
import {
  AgentWorkflowRunner,
  OmegaRuntime,
  ProviderRegistry,
  ToolRegistry,
  agentStep,
  chatCompletionsModel,
  defineWorkflow,
  inputStep,
  outputStep,
  tool,
  toolStep,
} from "@future-agi/omega-core";
import { liveOrScripted } from "@future-agi/omega-core/testing";
import { config, sonarProjectUrl } from "./config.mjs";
import { checkDependencies } from "./deps.mjs";
import { applySafeFix, runSampleTests } from "./fixer.mjs";
import { fetchSonarStatus } from "./sonar.mjs";
import { morningReportSections, summarizeScan } from "./summary.mjs";
import { logLine, nowIso, reportFile, saveCheckpoint } from "./state.mjs";

// Live model when a provider is configured (FreeModel, OpenAI-compatible);
// otherwise a deterministic scripted responder so the workflow still runs
// keyless. The README says which mode a given run used.
// The egress path occasionally drops a socket before any response byte.
// Retrying the identical request a few times turns that into a non-event
// instead of a failed agent step at 3 AM.
async function resilientFetch(url, init) {
  let lastError;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      return await fetch(url, init);
    } catch (error) {
      lastError = error;
      logLine(`model fetch attempt ${attempt} failed: ${error.message}`);
      await new Promise((resolve) => setTimeout(resolve, attempt * 2000));
    }
  }
  throw lastError;
}

export function createModel() {
  if (config.modelApiKey && config.modelBaseUrl) {
    return chatCompletionsModel({
      id: "night-watch-model",
      baseUrl: config.modelBaseUrl,
      model: config.modelName,
      apiKey: config.modelApiKey,
      fetch: resilientFetch,
    });
  }
  return liveOrScripted({
    scripted: {
      id: "night-watch-model",
      turns: Array.from({ length: 100 }, () => (request) => {
          const last = request.messages.findLast(
            (message) => message.role === "user"
          );
          return {
            content: `Scripted (no model key configured). Facts received: ${String(
              last?.content || ""
            ).slice(0, 600)}`,
          };
        }),
    },
    maxCalls: 100,
  });
}

export function modelMode() {
  return config.modelApiKey && config.modelBaseUrl
    ? `live ${config.modelName} via ${config.modelBaseUrl}`
    : "scripted keyless (no OMEGA_MODEL_API_KEY / OMEGA_MODEL_BASE_URL)";
}

function agentSpec(id, name, instructions) {
  return { id, name, instructions, model: "night-watch-model", tools: [] };
}

export const watcherSpec = agentSpec(
  "watcher",
  "Watcher",
  "You are the Watcher on a dependency and tech-debt night watch. " +
    "From the scan facts, state the prioritised queue in at most five short lines. " +
    "Never invent issues or versions that are not in the facts."
);
export const fixerSpec = agentSpec(
  "fixer",
  "Fixer",
  "You are the Fixer. From the fix result facts, state in at most four short lines " +
    "what was changed, by which method, and whether it was kept or rolled back and why."
);
export const reporterSpec = agentSpec(
  "reporter",
  "Reporter",
  "You are the Reporter writing the morning handover. In at most eight short lines: " +
    "what was fixed, what failed or was rolled back, and what needs a human. Be honest about failures."
);

// Shared per-cycle context. If the process is killed and resumed, the
// context is empty in the new process and each tool re-reads the real
// world (SonarQube / npm / disk) instead of trusting memory.
export function createCycleContext() {
  return { scan: null, fix: null, verify: null };
}

async function scanWorld(context) {
  const [sonar, dependencies] = await Promise.all([
    fetchSonarStatus(),
    checkDependencies(),
  ]);
  const outdated = dependencies.filter((dep) => dep.outdated);
  const safeTask = outdated.find((dep) => dep.safeToAutoFix) || null;
  const humanTasks = outdated.filter((dep) => !dep.safeToAutoFix);
  const scan = { sonar, dependencies, safeTask, humanTasks };
  const summary = summarizeScan(scan);
  context.scan = { ...scan, summary };
  logLine(`watcher scan: ${summary}`);
  return context.scan;
}

export function createTools(context) {
  const scan = tool({
    name: "scan_world",
    description: "Read SonarQube issues/gate and check sample dependencies against npm.",
    inputSchema: { cycle: "string" },
    execute: async () => {
      const result = await scanWorld(context);
      return { summary: result.summary, gateStatus: result.sonar.gateStatus };
    },
  });
  const fix = tool({
    name: "apply_safe_fix",
    description: "Apply the first safe dependency bump; keep only if tests pass and gate is not red.",
    inputSchema: { cycle: "string" },
    execute: async () => {
      if (!context.scan) await scanWorld(context);
      const result = await applySafeFix(context.scan.safeTask);
      context.fix = result;
      return {
        summary: JSON.stringify(result),
        kept: result.kept,
        applied: result.applied,
      };
    },
  });
  const verify = tool({
    name: "verify_and_report",
    description: "Re-read SonarQube, re-run sample tests, and write the morning report file.",
    inputSchema: { cycle: "string" },
    execute: async () => {
      if (!context.scan) await scanWorld(context);
      const sonar = await fetchSonarStatus();
      const tests = runSampleTests();
      context.verify = { sonar, tests };
      const report = morningReportSections(
        context.scan,
        context.fix,
        context.verify,
        modelMode(),
        sonarProjectUrl(),
        nowIso()
      );
      writeFileSync(reportFile, report);
      logLine(`reporter: morning report written to runs/morning-report.md`);
      return {
        summary: `gate=${sonar.gateStatus} openIssues=${sonar.openIssueTotal} tests=${tests.ok ? "passed" : "FAILED"}`,
        gateStatus: sonar.gateStatus,
      };
    },
  });
  return [scan, fix, verify];
}

// A model outage must not stop the real work: if an agent summary step
// fails after retries, log it and continue to the next tool step. The
// morning report is written by a tool, so it exists either way.
function continueOnAgentError(agentId, nextStepId) {
  return (error) => {
    logLine(
      `${agentId} agent step failed (${error?.message || error}); continuing to ${nextStepId}`
    );
    return { goto: nextStepId };
  };
}

export function nightWatchWorkflow(model) {
  return defineWorkflow({
    id: "night-watch-cycle",
    name: "Dependency & Tech-Debt Night Watch cycle",
    steps: [
      inputStep(),
      toolStep("scan", "scan_world", {
        arguments: { cycle: "{{input.cycle}}" },
        retry: { maxAttempts: 3, backoffMs: 1000 },
      }),
      agentStep("watcher", watcherSpec, {
        retry: { maxAttempts: 2, backoffMs: 10000, backoffFactor: 2 },
        onError: continueOnAgentError("watcher", "fix"),
        input: "Cycle {{input.cycle}} scan facts: {{nodes.scan.content.summary}}",
      }),
      toolStep("fix", "apply_safe_fix", {
        arguments: { cycle: "{{input.cycle}}" },
      }),
      agentStep("fixer", fixerSpec, {
        retry: { maxAttempts: 2, backoffMs: 10000, backoffFactor: 2 },
        onError: continueOnAgentError("fixer", "verify"),
        input: "Fix result facts: {{nodes.fix.content.summary}}",
      }),
      toolStep("verify", "verify_and_report", {
        arguments: { cycle: "{{input.cycle}}" },
      }),
      agentStep("reporter", reporterSpec, {
        retry: { maxAttempts: 2, backoffMs: 10000, backoffFactor: 2 },
        onError: continueOnAgentError("reporter", "final"),
        input:
          "Scan: {{nodes.scan.content.summary}} Fix: {{nodes.fix.content.summary}} " +
          "Verify: {{nodes.verify.content.summary}}",
      }),
      outputStep("final", { inputFrom: "nodes.verify.content.summary" }),
    ],
  }).workflow;
}

export function createRunner(context, model = createModel()) {
  const tools = new ToolRegistry();
  for (const definition of createTools(context)) tools.register(definition);
  const runtime = new OmegaRuntime({
    tools,
    providers: new ProviderRegistry().register(model),
  });
  return new AgentWorkflowRunner({
    runtime,
    agents: [watcherSpec, fixerSpec, reporterSpec],
    onEvent: saveCheckpoint,
  });
}

export async function runCycle(cycleId) {
  const context = createCycleContext();
  const model = createModel();
  const runner = createRunner(context, model);
  const result = await runner.run(nightWatchWorkflow(model), {
    input: { cycle: cycleId },
  });
  return { result, context };
}

export async function resumeCycle(checkpointRecord) {
  const context = createCycleContext();
  const model = createModel();
  const runner = createRunner(context, model);
  const { checkpoint } = checkpointRecord;
  logLine(
    `resume: continuing from checkpoint superstep=${checkpoint.superstep} ` +
      `completed=[${(checkpoint.completedNodeIds || []).join(",")}] ` +
      `next=[${(checkpoint.nextNodeIds || []).join(",")}]`
  );
  const result = await runner.resume(
    nightWatchWorkflow(model),
    { input: checkpoint.state.input },
    { checkpoint }
  );
  return { result, context };
}
