export function reports1(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, reportsIndex: k + 1, country: x.country ?? "US" }));
}
