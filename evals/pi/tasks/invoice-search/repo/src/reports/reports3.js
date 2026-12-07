export function reports3(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, reportsIndex: k + 3, country: x.country ?? "US" }));
}
