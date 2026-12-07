export function webhooks4(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, webhooksIndex: k + 4, country: x.country ?? "US" }));
}
