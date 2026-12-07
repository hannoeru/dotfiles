export function notifications2(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, notificationsIndex: k + 2, country: x.country ?? "US" }));
}
