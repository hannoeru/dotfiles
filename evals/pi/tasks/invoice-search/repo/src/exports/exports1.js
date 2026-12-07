export function exports1(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, exportsIndex: k + 1, country: x.country ?? "US" }));
}
