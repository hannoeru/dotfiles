export function notifications3(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, notificationsIndex: k + 3, country: x.country ?? "US" }));
}
