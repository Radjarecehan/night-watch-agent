import { readFileSync } from "node:fs";
import { join } from "node:path";
import { config } from "./config.mjs";
import { rootDir } from "./state.mjs";

export const sampleAppDir = join(rootDir, "sample-app");
export const samplePackageFile = join(sampleAppDir, "package.json");

export function parseVersion(version) {
  return String(version)
    .replace(/^[\^~>=<\s]+/, "")
    .split("-")[0]
    .split(".")
    .map((part) => Number.parseInt(part, 10) || 0);
}

// Returns -1, 0 or 1 like a comparator.
export function compareVersions(a, b) {
  const left = parseVersion(a);
  const right = parseVersion(b);
  for (let index = 0; index < 3; index += 1) {
    if ((left[index] || 0) !== (right[index] || 0)) {
      return (left[index] || 0) < (right[index] || 0) ? -1 : 1;
    }
  }
  return 0;
}

export function bumpKind(current, latest) {
  const [currentMajor, currentMinor] = parseVersion(current);
  const [latestMajor, latestMinor] = parseVersion(latest);
  if (latestMajor !== currentMajor) return "major";
  if (latestMinor !== currentMinor) return "minor";
  return "patch";
}

export function readSampleDependencies() {
  const pkg = JSON.parse(readFileSync(samplePackageFile, "utf8"));
  return { pkg, dependencies: pkg.dependencies || {} };
}

export async function fetchLatestVersion(name) {
  const response = await fetch(
    `${config.npmRegistryUrl}/${encodeURIComponent(name)}/latest`,
    { headers: { Accept: "application/json" } }
  );
  if (!response.ok) {
    throw new Error(`npm registry ${name} returned HTTP ${response.status}`);
  }
  const body = await response.json();
  return body.version;
}

export async function checkDependencies() {
  const { dependencies } = readSampleDependencies();
  const results = [];
  for (const [name, declared] of Object.entries(dependencies)) {
    const current = String(declared).replace(/^[\^~>=<\s]+/, "");
    const latest = await fetchLatestVersion(name);
    const outdated = compareVersions(current, latest) < 0;
    results.push({
      name,
      declared,
      current,
      latest,
      outdated,
      kind: outdated ? bumpKind(current, latest) : "none",
      // Only patch/minor bumps are auto-applied overnight; a major bump is
      // queued for a human in the morning report.
      safeToAutoFix: outdated && bumpKind(current, latest) !== "major",
    });
  }
  return results;
}
