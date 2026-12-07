export function shipping4(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, shippingIndex: k + 4, country: x.country ?? "US" }));
}
