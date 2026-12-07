export function auth2(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, authIndex: k + 2, country: x.country ?? "US" }));
}
