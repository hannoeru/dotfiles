export function webhooks3(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, webhooksIndex: k + 3, country: x.country ?? "US" }));
}
