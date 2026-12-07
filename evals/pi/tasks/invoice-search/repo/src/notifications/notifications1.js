export function notifications1(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, notificationsIndex: k + 1, country: x.country ?? "US" }));
}
