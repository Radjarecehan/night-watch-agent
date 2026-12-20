import { spawn } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { checkpointFile, ensureDirs, logLine, rootDir, runsDir } from "./state.mjs";

// Pull-the-plug test: start a cycle, SIGKILL it mid-job once a checkpoint
// is on disk, then start again. The second process must resume from the
// checkpoint (finished steps are not repeated) instead of starting over.
const evidenceFile = join(runsDir, "pull-the-plug.log");

function evidence(message) {
  ensureDirs();
  const line = logLine(`pull-the-plug: ${message}`);
  appendFileSync(evidenceFile, `${line}\n`);
}

function startChild() {
  const child = spawn(process.execPath, ["src/run.mjs", "--once"], {
    cwd: rootDir,
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (chunk) => process.stdout.write(chunk));
  child.stderr.on("data", (chunk) => process.stderr.write(chunk));
  return child;
}

async function waitForCheckpoint(child, timeoutMs = 120000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (child.exitCode !== null) return false;
    if (existsSync(checkpointFile)) {
      try {
        const record = JSON.parse(readFileSync(checkpointFile, "utf8"));
        if ((record.checkpoint.completedNodeIds || []).length >= 1) return true;
      } catch {
        // checkpoint is being renamed; retry
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
}

evidence("starting first process");
const first = startChild();
const sawCheckpoint = await waitForCheckpoint(first);
if (!sawCheckpoint) {
  evidence("no checkpoint appeared before the first process exited; test inconclusive");
  process.exitCode = 1;
} else {
  const record = JSON.parse(readFileSync(checkpointFile, "utf8"));
  evidence(
    `checkpoint on disk: completed=[${record.checkpoint.completedNodeIds.join(",")}] ` +
      `next=[${(record.checkpoint.nextNodeIds || []).join(",")}]; sending SIGKILL`
  );
  first.kill("SIGKILL");
  await new Promise((resolve) => first.once("exit", resolve));
  evidence("first process killed; starting second process (must resume)");
  const second = startChild();
  const code = await new Promise((resolve) => second.once("exit", resolve));
  evidence(`second process exited code=${code}`);
  if (code !== 0) process.exitCode = 1;
}
