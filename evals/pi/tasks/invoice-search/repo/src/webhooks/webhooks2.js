export function webhooks2(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, webhooksIndex: k + 2, country: x.country ?? "US" }));
}
