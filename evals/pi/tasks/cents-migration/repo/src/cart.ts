import { getProduct } from "./catalog.ts";
import type { CartLine } from "./types.ts";

export function cartTotal(lines: CartLine[]): number {
  return lines.reduce((sum, line) => sum + getProduct(line.productId).price * line.quantity, 0);
}

export function applyDiscount(total: number, percent: number): number {
  return total - total * (percent / 100);
}
