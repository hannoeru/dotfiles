import { getProduct } from "./catalog.ts";
import type { CartLine } from "./types.ts";

export function cartTotal(lines: CartLine[]): number {
  return lines.reduce((sum, line) => sum + getProduct(line.productId).priceCents * line.quantity, 0);
}

export function applyDiscount(totalCents: number, percent: number): number {
  return totalCents - Math.round((totalCents * percent) / 100);
}
