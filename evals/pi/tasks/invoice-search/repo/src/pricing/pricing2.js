export function pricing2(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, pricingIndex: k + 2, country: x.country ?? "US" }));
}

export const REGION_LABELS = { JA: "Japan (legacy)", JP: "Japan" };
