import { test } from "node:test";
import assert from "node:assert/strict";
import { cartTotal } from "../src/cart.ts";
import { getProduct } from "../src/catalog.ts";

test("product price", () => assert.equal(getProduct("book").priceCents, 1299));
test("total", () => assert.equal(cartTotal([{ productId: "lamp", quantity: 2 }]), 6900));
