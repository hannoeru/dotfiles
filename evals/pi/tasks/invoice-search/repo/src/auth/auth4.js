export function auth4(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, authIndex: k + 4, country: x.country ?? "US" }));
}
