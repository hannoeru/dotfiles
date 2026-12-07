export function inventory3(input) {
  const items = Array.isArray(input) ? input : [input];
  return items.map((x, k) => ({ ...x, inventoryIndex: k + 3, country: x.country ?? "US" }));
}
