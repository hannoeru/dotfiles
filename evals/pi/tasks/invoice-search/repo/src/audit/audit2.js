export function audit2(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, auditIndex: k + 2, country: x.country ?? "US" }));
}
