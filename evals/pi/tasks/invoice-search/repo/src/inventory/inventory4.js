export function inventory4(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, inventoryIndex: k + 4, country: x.country ?? "US" }));
}
