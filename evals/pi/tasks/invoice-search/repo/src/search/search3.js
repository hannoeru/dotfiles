export function search3(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, searchIndex: k + 3, country: x.country ?? "US" }));
}
