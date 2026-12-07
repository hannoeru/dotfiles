import { test } from "node:test";
import assert from "node:assert/strict";
import * as api from "../src/api/index.js";
import { routes } from "../src/routes.js";
import { displayName } from "../src/profile.js";

test("new name exported, old name gone", async () => {
  assert.equal(typeof api.loadUser, "function");
  assert.equal("fetchUserData" in api, false);
  assert.deepEqual(await api.loadUser(2), { id: 2, name: "Lin" });
  await assert.rejects(api.loadUser(9), /loadUser: no user 9/);
});
test("callers still work", async () => {
  assert.equal(await displayName(2), "LIN");
  assert.equal((await routes["GET /users/:id"]({ id: "1" })).name, "Ada");
});
