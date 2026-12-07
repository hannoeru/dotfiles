export function pricing1(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, pricingIndex: k + 1, country: x.country ?? "US" }));
}
