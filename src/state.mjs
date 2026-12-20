import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const rootDir = join(dirname(fileURLToPath(import.meta.url)), "..");
export const stateDir = join(rootDir, "state");
export const runsDir = join(rootDir, "runs");
export const checkpointFile = join(stateDir, "checkpoint.json");
export const runStateFile = join(stateDir, "run-state.json");
export const logFile = join(runsDir, "night-watch.log");
export const cyclesFile = join(runsDir, "cycles.jsonl");
export const reportFile = join(runsDir, "morning-report.md");

export function nowIso() {
  return new Date().toISOString();
}

export function ensureDirs() {
  mkdirSync(stateDir, { recursive: true });
  mkdirSync(runsDir, { recursive: true });
}

// Atomic write: a kill mid-write leaves the previous file intact.
export function writeJsonAtomic(file, value) {
  ensureDirs();
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(tmp, file);
}

export function readJson(file, fallback = null) {
  if (!existsSync(file)) return fallback;
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

export function logLine(message) {
  ensureDirs();
  const line = `[${nowIso()}] ${message}`;
  appendFileSync(logFile, `${line}\n`);
  console.log(line);
  return line;
}

export function appendCycle(record) {
  ensureDirs();
  appendFileSync(cyclesFile, `${JSON.stringify(record)}\n`);
}

export function saveCheckpoint(event) {
  if (event.kind !== "workflow.checkpointed") return;
  writeJsonAtomic(checkpointFile, {
    workflowRunId: event.workflowRunId,
    savedAt: nowIso(),
    checkpoint: event.checkpoint,
  });
  logLine(
    `checkpoint saved: phase=${event.checkpoint.phase} superstep=${event.checkpoint.superstep} ` +
      `completed=[${(event.checkpoint.completedNodeIds || []).join(",")}] ` +
      `next=[${(event.checkpoint.nextNodeIds || []).join(",")}]`
  );
}

export function loadCheckpoint() {
  return readJson(checkpointFile, null);
}
