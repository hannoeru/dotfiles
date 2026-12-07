export function shipping0(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, shippingIndex: k + 0, country: x.country ?? "US" }));
}
