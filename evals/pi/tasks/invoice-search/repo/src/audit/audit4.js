export function audit4(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, auditIndex: k + 4, country: x.country ?? "US" }));
}
