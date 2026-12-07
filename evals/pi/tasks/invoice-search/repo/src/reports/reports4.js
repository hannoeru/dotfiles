export function reports4(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, reportsIndex: k + 4, country: x.country ?? "US" }));
}
