export function webhooks1(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, webhooksIndex: k + 1, country: x.country ?? "US" }));
}
