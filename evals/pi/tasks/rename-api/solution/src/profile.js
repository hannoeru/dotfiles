import * as api from "./api/index.js";

export async function displayName(id) {
  const user = await api.loadUser(id);
  return user.name.toUpperCase();
}
