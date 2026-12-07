export function reports0(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, reportsIndex: k + 0, country: x.country ?? "US" }));
}
