import { test } from "node:test";
import assert from "node:assert/strict";
import { LRUCache } from "../src/lru.ts";

test("evicts the least recently used key", () => {
  const c = new LRUCache<string, number>({ capacity: 2 });
  c.set("a", 1); c.set("b", 2); c.get("a"); c.set("c", 3);
  assert.equal(c.get("b"), undefined);
  assert.equal(c.get("a"), 1);
  assert.equal(c.get("c"), 3);
  assert.equal(c.size, 2);
});
test("overwrite keeps one entry and refreshes order", () => {
  const c = new LRUCache<string, number>({ capacity: 2 });
  c.set("a", 1); c.set("b", 2); c.set("a", 9); c.set("c", 3);
  assert.equal(c.get("a"), 9);
  assert.equal(c.get("b"), undefined);
});
test("ttl expiry, get does not extend, expired do not count", () => {
  let t = 0;
  const c = new LRUCache<string, number>({ capacity: 2, ttlMs: 100, now: () => t });
  c.set("a", 1); t = 50; assert.equal(c.get("a"), 1);
  c.set("b", 2); t = 100; assert.equal(c.get("a"), undefined);
  assert.equal(c.size, 1);
  c.set("c", 3); c.set("d", 4);
  assert.equal(c.get("c"), 3);
  assert.equal(c.get("b"), undefined);
  assert.equal(c.delete("c"), true);
  assert.equal(c.delete("c"), false);
  t = 1000; assert.equal(c.delete("d"), false);
  assert.equal(c.size, 0);
});
