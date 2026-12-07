import { test } from "node:test";
import assert from "node:assert/strict";
import { computeInvoice } from "../src/invoice.js";
import { taxRate, normalizeCountry } from "../src/tax/regions.js";

const lines = [{ unitPrice: 100, quantity: 2 }, { unitPrice: 50, quantity: 1, discount: 0.1 }];
test("Japan is taxed at 10% for every code form", () => {
  for (const id of ["c1", "c4"]) assert.deepEqual(computeInvoice(id, lines), { customer: id, subtotal: 245, tax: 24.5, total: 269.5 });
  for (const code of ["JP", "jp", " JPN "]) assert.equal(taxRate(code), 0.1);
  assert.equal(normalizeCountry("JPN"), "JP");
});
test("other countries unchanged", () => {
  assert.equal(computeInvoice("c2", lines).tax, 0);
  assert.equal(computeInvoice("c3", lines).tax, 46.55);
  assert.equal(taxRate("UK"), 0.2);
  assert.equal(taxRate("KOR"), 0.1);
  assert.equal(taxRate("XX"), 0);
});
