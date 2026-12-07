export function reports2(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, reportsIndex: k + 2, country: x.country ?? "US" }));
}
