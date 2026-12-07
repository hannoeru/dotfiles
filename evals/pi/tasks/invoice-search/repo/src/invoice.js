import { getCustomer } from "./customers/store.js";
import { taxRate } from "./tax/regions.js";
import { lineTotal } from "./lines/total.js";
import { roundCents } from "./util/money.js";

export function computeInvoice(customerId, lines) {
  const customer = getCustomer(customerId);
  const subtotal = roundCents(lines.reduce((sum, line) => sum + lineTotal(line), 0));
  const tax = roundCents(subtotal * taxRate(customer.country));
  return { customer: customer.id, subtotal, tax, total: roundCents(subtotal + tax) };
}
