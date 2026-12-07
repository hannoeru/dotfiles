export function inventory0(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, inventoryIndex: k + 0, country: x.country ?? "US" }));
}
