export function notifications0(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, notificationsIndex: k + 0, country: x.country ?? "US" }));
}
