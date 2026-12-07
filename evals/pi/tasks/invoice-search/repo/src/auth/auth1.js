export function auth1(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, authIndex: k + 1, country: x.country ?? "US" }));
}
