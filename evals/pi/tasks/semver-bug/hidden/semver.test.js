import { test } from "node:test";
import assert from "node:assert/strict";
import { compareVersions, sortVersions } from "../src/semver.js";

test("spec precedence example", () => {
  const ordered = ["1.0.0-alpha", "1.0.0-alpha.1", "1.0.0-alpha.beta", "1.0.0-beta", "1.0.0-beta.2", "1.0.0-beta.11", "1.0.0-rc.1", "1.0.0"];
  const shuffled = [ordered[5], ordered[0], ordered[7], ordered[2], ordered[6], ordered[1], ordered[4], ordered[3]];
  assert.deepEqual(sortVersions(shuffled), ordered);
});
test("major and patch numbers", () => {
  assert.equal(compareVersions("2.0.0", "10.0.0"), -1);
  assert.equal(compareVersions("1.0.10", "1.0.9"), 1);
  assert.equal(compareVersions("3.4.5", "3.4.5"), 0);
});
test("build metadata is ignored", () => {
  assert.equal(compareVersions("1.0.0+build.1", "1.0.0+build.2"), 0);
  assert.equal(compareVersions("1.0.0-alpha+001", "1.0.0-alpha"), 0);
});
