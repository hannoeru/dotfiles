const customers = new Map([
  ["c1", { id: "c1", name: "Akiko", country: "JPN" }],
  ["c2", { id: "c2", name: "Bob", country: "USA" }],
  ["c3", { id: "c3", name: "Clara", country: "de" }],
  ["c4", { id: "c4", name: "Daiki", country: "jp" }],
]);
export const getCustomer = (id) => customers.get(id);
