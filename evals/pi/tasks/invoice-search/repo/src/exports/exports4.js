export function exports4(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, exportsIndex: k + 4, country: x.country ?? "US" }));
}
