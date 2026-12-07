import { test } from "node:test";
import assert from "node:assert/strict";
import { displayName } from "../src/profile.js";
import { fetchUserData } from "../src/api/index.js";

test("display name", async () => assert.equal(await displayName(1), "ADA"));
test("missing user", async () => assert.rejects(fetchUserData(9), /fetchUserData: no user 9/));
