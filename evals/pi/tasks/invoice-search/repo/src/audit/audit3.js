export function audit3(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, auditIndex: k + 3, country: x.country ?? "US" }));
}
