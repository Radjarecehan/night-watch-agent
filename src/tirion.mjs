import { spawnSync } from "node:child_process";
import { config } from "./config.mjs";
import { logLine, rootDir } from "./state.mjs";

// Hand one small, bounded fix to Tirion headlessly. Tirion is the coding
// agent that writes the change; Omega decides whether it may stay.
// When Tirion is not configured (no model provider), this returns a clear
// not-configured result instead of pretending a fix happened, and the
// deterministic safe-bump path in fixer.mjs is used and labelled as such.
export function runTirionFix(taskDescription) {
  if (!config.tirionEnabled) {
    return {
      attempted: false,
      ok: false,
      reason:
        "TIRION_ENABLED is not 1 (no Tirion model provider configured in this environment)",
    };
  }
  const prompt =
    `In sample-app/package.json, ${taskDescription}. ` +
    "Make only that change, keep the JSON valid, and stop.";
  logLine(`tirion: handing fix to ${config.tirionBin} --prompt (headless)`);
  const run = spawnSync(
    config.tirionBin,
    ["--prompt", prompt, "--access", "workspace", "--mode", "build"],
    { cwd: rootDir, encoding: "utf8", timeout: 10 * 60 * 1000 }
  );
  const output = `${run.stdout || ""}\n${run.stderr || ""}`.trim();
  logLine(
    `tirion: exited status=${run.status} outputChars=${output.length}`
  );
  return {
    attempted: true,
    ok: run.status === 0,
    status: run.status,
    outputExcerpt: output.slice(-1500),
  };
}

export function tirionVersion() {
  const run = spawnSync(config.tirionBin, ["--version"], {
    encoding: "utf8",
    timeout: 30000,
  });
  return run.status === 0 ? (run.stdout || "").trim() : "not available";
}
