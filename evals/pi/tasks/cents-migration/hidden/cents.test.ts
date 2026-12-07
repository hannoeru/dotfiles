import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applyDiscount, cartTotal } from "../src/cart.ts";
import { getProduct } from "../src/catalog.ts";
import { formatPrice } from "../src/format.ts";
import { receipt } from "../src/receipt.ts";

test("data uses integer cents", () => {
  const data = JSON.parse(readFileSync(new URL("../data/products.json", import.meta.url), "utf8"));
  assert.deepEqual(data.map((p: any) => [p.id, p.priceCents, "price" in p]), [["pen", 10, false], ["book", 1299, false], ["lamp", 3450, false]]);
  assert.equal(getProduct("pen").priceCents, 10);
});
test("exact totals in cents", () => {
  assert.equal(cartTotal([{ productId: "pen", quantity: 3 }]), 30);
  assert.equal(cartTotal([{ productId: "book", quantity: 3 }, { productId: "pen", quantity: 1 }]), 3907);
  assert.ok(Number.isInteger(applyDiscount(3907, 15)));
});
test("formatting takes cents", () => {
  assert.equal(formatPrice(30), "$0.30");
  assert.equal(formatPrice(1299), "$12.99");
  assert.equal(formatPrice(5), "$0.05");
  assert.equal(formatPrice(123456), "$1234.56");
  assert.equal(receipt([{ productId: "pen", quantity: 3 }]), "3 x Pen @ $0.10\nTotal: $0.30");
});
