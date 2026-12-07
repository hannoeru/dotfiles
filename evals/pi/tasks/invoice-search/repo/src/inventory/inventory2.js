export function inventory2(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, inventoryIndex: k + 2, country: x.country ?? "US" }));
}
