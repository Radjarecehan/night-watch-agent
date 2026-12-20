// Central configuration. Every value can be overridden by environment
// variable; no secret is ever read from a file in this repository.
export const config = {
  sonarBaseUrl: process.env.SONAR_BASE_URL || "https://sonarcloud.io",
  sonarProjectKey:
    process.env.SONAR_PROJECT_KEY || "Radjarecehan_night-watch-agent",
  sonarOrganization: process.env.SONAR_ORGANIZATION || "radjarecehan",
  npmRegistryUrl: process.env.NPM_REGISTRY_URL || "https://registry.npmjs.org",
  modelBaseUrl: process.env.OMEGA_MODEL_BASE_URL || "",
  modelName: process.env.OMEGA_MODEL || "gpt-6-luna",
  modelApiKey: process.env.OMEGA_MODEL_API_KEY || "",
  tirionBin: process.env.TIRION_BIN || "tirion",
  tirionEnabled: process.env.TIRION_ENABLED === "1",
  intervalMinutes: Number(process.env.NIGHT_WATCH_INTERVAL_MINUTES || 30),
  durationHours: Number(process.env.NIGHT_WATCH_DURATION_HOURS || 6.5),
};

export function sonarProjectUrl() {
  return `${config.sonarBaseUrl}/project/overview?id=${encodeURIComponent(
    config.sonarProjectKey
  )}`;
}
