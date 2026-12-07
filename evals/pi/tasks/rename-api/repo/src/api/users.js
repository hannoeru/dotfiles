const db = new Map([[1, { id: 1, name: "Ada" }], [2, { id: 2, name: "Lin" }]]);

export async function fetchUserData(id) {
  const user = db.get(id);
  if (!user) throw new Error(`fetchUserData: no user ${id}`);
  return { ...user };
}
