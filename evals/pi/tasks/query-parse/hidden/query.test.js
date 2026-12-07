import { test } from "node:test";
import assert from "node:assert/strict";
import { parseQuery } from "../src/query.js";

const plain = (o) => JSON.parse(JSON.stringify(o));
test("basics", () => {
  assert.deepEqual(plain(parseQuery("/p?a=1&b=two")), { a: "1", b: "two" });
  assert.deepEqual(plain(parseQuery("/p")), {});
  assert.deepEqual(plain(parseQuery("/p?")), {});
  assert.deepEqual(plain(parseQuery("/p?a=1#frag?x=2")), { a: "1" });
});
test("edges", () => {
  assert.deepEqual(plain(parseQuery("?flag&&x=a=b&q=hello+world%21")), { flag: "", x: "a=b", q: "hello world!" });
  assert.deepEqual(plain(parseQuery("?t=1&t=2&t=3&u=1")), { t: ["1", "2", "3"], u: "1" });
  assert.deepEqual(plain(parseQuery("?name=%E6%97%A5%E6%9C%AC&bad=100%&worse=%zz%41")), { name: "日本", bad: "100%", worse: "%zzA" });
  assert.deepEqual(plain(parseQuery("?a%2Bb=c%2Bd")), { "a+b": "c+d" });
});
test("no prototype", () => {
  const r = parseQuery("?__proto__=x&constructor=y");
  assert.equal(Object.getPrototypeOf(r), null);
  assert.equal(r.__proto__, "x");
  assert.equal(r.constructor, "y");
  assert.equal({}.x, undefined);
});
