export function exports2(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, exportsIndex: k + 2, country: x.country ?? "US" }));
}
