export function auth0(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, authIndex: k + 0, country: x.country ?? "US" }));
}
