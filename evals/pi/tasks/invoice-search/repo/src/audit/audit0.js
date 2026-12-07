export function audit0(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, auditIndex: k + 0, country: x.country ?? "US" }));
}
