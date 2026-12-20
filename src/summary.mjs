export function summarizeScan(scan) {
  const { sonar, dependencies, safeTask, humanTasks } = scan;
  return (
    `SonarQube gate=${sonar.gateStatus} openIssues=${sonar.openIssueTotal} ` +
    `measures=${JSON.stringify(sonar.measures)}; ` +
    `dependencies=${dependencies
      .map((dep) => `${dep.name}@${dep.current}->${dep.latest}${dep.outdated ? " (outdated)" : ""}`)
      .join(", ")}; ` +
    `safeTask=${safeTask ? `${safeTask.name} ${safeTask.current}->${safeTask.latest}` : "none"}; ` +
    `humanTasks=${humanTasks.map((dep) => dep.name).join(",") || "none"}`
  );
}

export function morningReportSections(scan, fix, verify, modelMode, sonarUrl, updatedAt) {
  const { sonar, tests } = verify;
  return [
    "# Morning report — Dependency & Tech-Debt Night Watch",
    "",
    `Updated: ${updatedAt}`,
    `Model mode: ${modelMode}`,
    `SonarQube: ${sonarUrl} gate=${sonar.gateStatus} openIssues=${sonar.openIssueTotal}`,
    "",
    "## Queue found by Watcher",
    scan.summary,
    "",
    "## Fixer result",
    fix ? JSON.stringify(fix, null, 2) : "no fix attempted this cycle",
    "",
    "## Verification",
    `Sample tests: ${tests.ok ? "passed" : "FAILED"}`,
    `SonarQube gate after fix: ${sonar.gateStatus}`,
    "",
    "## Needs a human",
    scan.humanTasks.length
      ? scan.humanTasks
          .map((dep) => `- ${dep.name} ${dep.current} -> ${dep.latest} (${dep.kind} bump, not auto-applied)`)
          .join("\n")
      : "- Nothing queued. Major bumps and red gates are never auto-merged.",
    "",
  ].join("\n");
}
