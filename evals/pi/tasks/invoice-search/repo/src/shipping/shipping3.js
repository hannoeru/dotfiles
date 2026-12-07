export function shipping3(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, shippingIndex: k + 3, country: x.country ?? "US" }));
}
