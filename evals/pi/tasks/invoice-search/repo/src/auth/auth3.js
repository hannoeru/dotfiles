export function auth3(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, authIndex: k + 3, country: x.country ?? "US" }));
}
