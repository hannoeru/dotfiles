import { test } from "node:test";
import assert from "node:assert/strict";
import { sortVersions } from "../src/semver.js";

test("sorts numeric parts as numbers", () => {
  assert.deepEqual(sortVersions(["1.10.0", "1.9.0", "1.2.0"]), ["1.2.0", "1.9.0", "1.10.0"]);
});
