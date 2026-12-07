export function shipping2(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, shippingIndex: k + 2, country: x.country ?? "US" }));
}
