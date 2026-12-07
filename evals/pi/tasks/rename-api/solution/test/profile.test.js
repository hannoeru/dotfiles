import { test } from "node:test";
import assert from "node:assert/strict";
import { displayName } from "../src/profile.js";
import { loadUser } from "../src/api/index.js";

test("display name", async () => assert.equal(await displayName(1), "ADA"));
test("missing user", async () => assert.rejects(loadUser(9), /loadUser: no user 9/));
