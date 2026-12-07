export function notifications4(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, notificationsIndex: k + 4, country: x.country ?? "US" }));
}
