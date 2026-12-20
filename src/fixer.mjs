import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { sampleAppDir, samplePackageFile } from "./deps.mjs";
import { fetchSonarStatus, gateIsRed } from "./sonar.mjs";
import { logLine } from "./state.mjs";
import { runTirionFix } from "./tirion.mjs";

export function applyDependencyBump(name, latest) {
  const before = readFileSync(samplePackageFile, "utf8");
  const pkg = JSON.parse(before);
  pkg.dependencies[name] = latest;
  writeFileSync(samplePackageFile, `${JSON.stringify(pkg, null, 2)}\n`);
  return before;
}

export function rollback(before) {
  writeFileSync(samplePackageFile, before);
}

export function runSampleTests() {
  const run = spawnSync(process.execPath, ["test.mjs"], {
    cwd: sampleAppDir,
    encoding: "utf8",
    timeout: 60000,
  });
  return {
    ok: run.status === 0,
    status: run.status,
    output: `${run.stdout || ""}${run.stderr || ""}`.trim().slice(-1000),
  };
}

// One safe fix, end to end:
//   Tirion is asked first; if Tirion is not configured here, the exact same
//   one-line version bump is applied deterministically and labelled.
//   The change is kept only when the sample tests pass AND the SonarQube
//   quality gate on main is not red. Anything else rolls the file back.
export async function applySafeFix(task) {
  if (!task) {
    return { applied: false, kept: false, reason: "no safe task queued" };
  }
  const before = readFileSync(samplePackageFile, "utf8");
  const tirion = runTirionFix(
    `update dependency "${task.name}" from ${task.current} to ${task.latest}`
  );
  let method = "tirion";
  const afterTirion = readFileSync(samplePackageFile, "utf8");
  const tirionApplied =
    tirion.ok && JSON.parse(afterTirion).dependencies?.[task.name] === task.latest;
  if (!tirionApplied) {
    method = tirion.attempted
      ? "deterministic-bump-after-tirion-did-not-apply"
      : "deterministic-bump-tirion-not-configured";
    // Restore first so the deterministic bump starts from a known file.
    rollback(before);
    applyDependencyBump(task.name, task.latest);
  }
  logLine(
    `fixer: ${task.name} ${task.current} -> ${task.latest} via ${method}`
  );

  const tests = runSampleTests();
  logLine(`fixer: sample tests ${tests.ok ? "passed" : "FAILED"}`);
  const sonar = await fetchSonarStatus();
  logLine(
    `fixer: SonarQube gate=${sonar.gateStatus} openIssues=${sonar.openIssueTotal}`
  );

  if (!tests.ok || gateIsRed(sonar)) {
    rollback(before);
    const reason = !tests.ok
      ? "sample tests failed"
      : "SonarQube quality gate is red (ERROR)";
    logLine(`fixer: ROLLED BACK ${task.name} (${reason})`);
    return {
      applied: true,
      kept: false,
      rolledBack: true,
      method,
      reason,
      tests,
      gateStatus: sonar.gateStatus,
    };
  }
  logLine(`fixer: KEPT ${task.name} ${task.latest} (tests green, gate not red)`);
  return {
    applied: true,
    kept: true,
    rolledBack: false,
    method,
    tests,
    gateStatus: sonar.gateStatus,
  };
}
