import { config } from "./config.mjs";
import {
  appendCycle,
  loadCheckpoint,
  logLine,
  nowIso,
  readJson,
  runStateFile,
  writeJsonAtomic,
} from "./state.mjs";
import { tirionVersion } from "./tirion.mjs";
import { modelMode, resumeCycle, runCycle } from "./workflow.mjs";

const once = process.argv.includes("--once");
// --cycle: run exactly one cycle of an ongoing multi-hour run, then exit
// while keeping run-state "running" (for schedulers that invoke one cycle
// at a time instead of holding a long-lived process). The run completes
// when a cycle finishes at or past the deadline.
const cycleMode = process.argv.includes("--cycle");
const intervalMs = Math.max(1, config.intervalMinutes) * 60 * 1000;
const durationMs = Math.max(0.01, config.durationHours) * 60 * 60 * 1000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runOneCycle(cycleNumber, startedAt) {
  const cycleId = `cycle-${cycleNumber}-${startedAt}`;
  logLine(`cycle ${cycleNumber} started (${cycleId})`);
  writeJsonAtomic(runStateFile, {
    status: "running",
    startedAt,
    cycleNumber,
    cycleId,
    cycleStartedAt: nowIso(),
    intervalMinutes: config.intervalMinutes,
    durationHours: config.durationHours,
    modelMode: modelMode(),
  });
  const { result, context } = await runCycle(cycleId);
  const record = {
    cycle: cycleNumber,
    cycleId,
    finishedAt: nowIso(),
    status: result.status,
    gateStatus: context.verify?.sonar?.gateStatus || context.scan?.sonar?.gateStatus,
    openIssues: context.scan?.sonar?.openIssueTotal,
    safeTask: context.scan?.safeTask
      ? `${context.scan.safeTask.name} ${context.scan.safeTask.current}->${context.scan.safeTask.latest}`
      : null,
    fixKept: context.fix?.kept ?? null,
    fixMethod: context.fix?.method ?? null,
    reporter: String(result.output || "").slice(0, 1000),
  };
  appendCycle(record);
  logLine(
    `cycle ${cycleNumber} finished status=${result.status} gate=${record.gateStatus} fixKept=${record.fixKept}`
  );
  return record;
}

async function main() {
  const previous = readJson(runStateFile, null);
  const resumingRun = previous?.status === "running";
  const startedAt = resumingRun ? previous.startedAt : nowIso();
  logLine(
    `night-watch starting pid=${process.pid} model=${modelMode()} ` +
      `tirion=${tirionVersion()} tirionEnabled=${config.tirionEnabled} ` +
      `intervalMinutes=${config.intervalMinutes} durationHours=${config.durationHours} once=${once}`
  );

  // Pull-the-plug: an unfinished checkpoint from a killed process is
  // resumed before any new cycle starts. Finished steps are not repeated.
  const checkpoint = loadCheckpoint();
  if (
    checkpoint?.checkpoint &&
    checkpoint.checkpoint.phase !== "completed" &&
    checkpoint.checkpoint.phase !== "finished" &&
    previous?.status === "running"
  ) {
    logLine("unfinished checkpoint found; resuming instead of starting over");
    const { result } = await resumeCycle(checkpoint);
    logLine(`resumed cycle finished status=${result.status}`);
    appendCycle({
      cycle: previous.cycleNumber,
      resumed: true,
      finishedAt: nowIso(),
      status: result.status,
      reporter: String(result.output || "").slice(0, 1000),
    });
  }

  const deadline = Date.parse(startedAt) + durationMs;
  let cycleNumber = resumingRun ? (previous?.cycleNumber || 0) + 1 : 1;
  for (;;) {
    try {
      await runOneCycle(cycleNumber, startedAt);
    } catch (error) {
      // One failed cycle (model hiccup, network) must not end the night.
      logLine(`cycle ${cycleNumber} FAILED: ${error?.message || error}`);
      appendCycle({
        cycle: cycleNumber,
        finishedAt: nowIso(),
        status: "failed",
        error: String(error?.message || error).slice(0, 500),
      });
      if (once) throw error;
    }
    cycleNumber += 1;
    if (cycleMode && Date.now() < deadline) {
      writeJsonAtomic(runStateFile, {
        status: "running",
        startedAt,
        cycleNumber: cycleNumber - 1,
        nextCycleAt: new Date(Date.now() + intervalMs).toISOString(),
        endsAt: new Date(deadline).toISOString(),
        modelMode: modelMode(),
      });
      logLine(
        `cycle mode: exiting; run continues until ${new Date(deadline).toISOString()}`
      );
      return;
    }
    if (once || Date.now() >= deadline) break;
    const waitMs = Math.min(intervalMs, Math.max(0, deadline - Date.now()));
    logLine(
      `sleeping ${Math.round(waitMs / 1000)}s until next cycle; ` +
        `run ends at ${new Date(deadline).toISOString()}`
    );
    writeJsonAtomic(runStateFile, {
      status: "running",
      startedAt,
      cycleNumber: cycleNumber - 1,
      nextCycleAt: new Date(Date.now() + waitMs).toISOString(),
      endsAt: new Date(deadline).toISOString(),
      modelMode: modelMode(),
    });
    await sleep(waitMs);
    if (Date.now() >= deadline) break;
  }
  writeJsonAtomic(runStateFile, {
    status: once ? "once-complete" : "complete",
    startedAt,
    finishedAt: nowIso(),
    cyclesCompleted: cycleNumber - 1,
    modelMode: modelMode(),
  });
  logLine("night-watch finished");
}

main().catch((error) => {
  logLine(`night-watch FAILED: ${error?.stack || error}`);
  process.exitCode = 1;
});
