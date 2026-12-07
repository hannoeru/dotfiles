export function webhooks0(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, webhooksIndex: k + 0, country: x.country ?? "US" }));
}
