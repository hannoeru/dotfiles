export function inventory1(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, inventoryIndex: k + 1, country: x.country ?? "US" }));
}
