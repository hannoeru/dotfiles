export function pricing3(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, pricingIndex: k + 3, country: x.country ?? "US" }));
}
