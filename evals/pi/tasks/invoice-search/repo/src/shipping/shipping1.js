export function shipping1(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, shippingIndex: k + 1, country: x.country ?? "US" }));
}
