import { test } from "node:test";
import assert from "node:assert/strict";
import { findPairs } from "../src/pairs.js";

function slow(nums, target) {
  const out = [];
  for (let i = 0; i < nums.length; i++) for (let j = i + 1; j < nums.length; j++) if (nums[i] + nums[j] === target) out.push([i, j]);
  return out;
}
test("same output on small inputs", () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) % 21 - 10;
  for (let n = 0; n < 60; n++) {
    const nums = Array.from({ length: n }, rnd);
    for (const t of [-3, 0, 4, 10]) assert.deepEqual(findPairs(nums, t), slow(nums, t));
  }
  assert.deepEqual(findPairs([2, 2, 2], 4), [[0, 1], [0, 2], [1, 2]]);
});
test("fast on 200k numbers", () => {
  const nums = Array.from({ length: 200000 }, (_, i) => (i * 7919) % 1000003);
  const start = performance.now();
  const out = findPairs(nums, 1000003);
  assert.ok(performance.now() - start < 1500, `took ${performance.now() - start} ms`);
  for (const [i, j] of out.slice(0, 50)) assert.equal(nums[i] + nums[j], 1000003);
  for (let k = 1; k < out.length; k++) assert.ok(out[k - 1][0] < out[k][0] || (out[k - 1][0] === out[k][0] && out[k - 1][1] < out[k][1]));
});
