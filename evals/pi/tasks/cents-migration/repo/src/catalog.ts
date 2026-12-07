import { readFileSync } from "node:fs";
import type { Product } from "./types.ts";

const products: Product[] = JSON.parse(readFileSync(new URL("../data/products.json", import.meta.url), "utf8"));

export function getProduct(id: string): Product {
  const product = products.find((p) => p.id === id);
  if (!product) throw new Error(`unknown product ${id}`);
  return product;
}
