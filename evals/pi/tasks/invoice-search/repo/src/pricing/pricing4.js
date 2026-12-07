export function pricing4(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, pricingIndex: k + 4, country: x.country ?? "US" }));
}
