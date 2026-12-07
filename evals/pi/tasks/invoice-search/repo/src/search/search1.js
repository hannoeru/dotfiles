export function search1(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, searchIndex: k + 1, country: x.country ?? "US" }));
}
