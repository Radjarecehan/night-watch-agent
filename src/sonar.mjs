import { config } from "./config.mjs";

// Real SonarQube Cloud reads over the public API. A public project needs no
// token for these endpoints; SONAR_TOKEN is honoured when present.
async function sonarGet(path) {
  const headers = { Accept: "application/json" };
  if (process.env.SONAR_TOKEN) {
    headers.Authorization = `Bearer ${process.env.SONAR_TOKEN}`;
  }
  const response = await fetch(`${config.sonarBaseUrl}${path}`, { headers });
  if (!response.ok) {
    throw new Error(`SonarQube ${path} returned HTTP ${response.status}`);
  }
  return response.json();
}

export async function fetchSonarStatus() {
  const key = encodeURIComponent(config.sonarProjectKey);
  const [gate, measures, issues] = await Promise.all([
    sonarGet(`/api/qualitygates/project_status?projectKey=${key}&branch=main`),
    sonarGet(
      `/api/measures/component?component=${key}` +
        "&metricKeys=bugs,vulnerabilities,code_smells,coverage,duplicated_lines_density,ncloc"
    ),
    sonarGet(
      `/api/issues/search?componentKeys=${key}&resolved=false&ps=20` +
        "&s=SEVERITY&asc=false"
    ),
  ]);
  const measureMap = {};
  for (const measure of measures.component?.measures || []) {
    measureMap[measure.metric] = measure.value;
  }
  return {
    projectKey: config.sonarProjectKey,
    gateStatus: gate.projectStatus?.status || "UNKNOWN",
    gateConditions: gate.projectStatus?.conditions || [],
    measures: measureMap,
    openIssues: (issues.issues || []).map((issue) => ({
      key: issue.key,
      rule: issue.rule,
      severity: issue.severity,
      type: issue.type,
      component: issue.component,
      line: issue.line || null,
      message: issue.message,
    })),
    openIssueTotal: issues.total ?? 0,
  };
}

// The gate is red only when SonarQube says ERROR. NONE means the last
// analysis produced no gate conditions (for example a README-only repo);
// that is reported honestly and never dressed up as a pass.
export function gateIsRed(status) {
  return status?.gateStatus === "ERROR";
}
