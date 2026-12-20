import assert from "node:assert/strict";
import { test } from "node:test";
import { bumpKind, compareVersions, parseVersion } from "../src/deps.mjs";
import { applyDependencyBump, rollback, runSampleTests } from "../src/fixer.mjs";
import { gateIsRed } from "../src/sonar.mjs";
import { readJson, writeJsonAtomic } from "../src/state.mjs";
import { join } from "node:path";
import { stateDir } from "../src/state.mjs";

test("version comparison", () => {
  assert.deepEqual(parseVersion("^4.17.20"), [4, 17, 20]);
  assert.equal(compareVersions("4.17.20", "4.17.21"), -1);
  assert.equal(compareVersions("4.17.21", "4.17.21"), 0);
  assert.equal(compareVersions("5.0.0", "4.9.9"), 1);
  assert.equal(bumpKind("4.17.20", "4.17.21"), "patch");
  assert.equal(bumpKind("4.17.20", "4.18.0"), "minor");
  assert.equal(bumpKind("4.17.20", "5.0.0"), "major");
});

test("gate is red only on ERROR", () => {
  assert.equal(gateIsRed({ gateStatus: "ERROR" }), true);
  assert.equal(gateIsRed({ gateStatus: "OK" }), false);
  assert.equal(gateIsRed({ gateStatus: "NONE" }), false);
});

test("atomic state write and read back", () => {
  const file = join(stateDir, "test-state.json");
  writeJsonAtomic(file, { hello: "night" });
  assert.deepEqual(readJson(file), { hello: "night" });
});

test("dependency bump can be rolled back exactly", () => {
  const before = applyDependencyBump("lodash", "4.17.21");
  rollback(before);
  const restored = readJson(
    join(stateDir, "..", "sample-app", "package.json")
  );
  assert.equal(restored.dependencies.lodash, JSON.parse(before).dependencies.lodash);
});

test("sample tests pass", () => {
  assert.equal(runSampleTests().ok, true);
});
