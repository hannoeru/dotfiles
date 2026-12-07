export function audit1(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, auditIndex: k + 1, country: x.country ?? "US" }));
}
