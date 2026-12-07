import { applyDiscount, cartTotal } from "./cart.ts";
import { getProduct } from "./catalog.ts";
import { formatPrice } from "./format.ts";
import type { CartLine } from "./types.ts";

export function receipt(lines: CartLine[], discountPercent = 0): string {
  const rows = lines.map((line) => {
    const product = getProduct(line.productId);
    return `${line.quantity} x ${product.name} @ ${formatPrice(product.priceCents)}`;
  });
  const total = applyDiscount(cartTotal(lines), discountPercent);
  return [...rows, `Total: ${formatPrice(total)}`].join("\n");
}
