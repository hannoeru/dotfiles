import * as api from "./api/index.js";

export async function displayName(id) {
  const user = await api.fetchUserData(id);
  return user.name.toUpperCase();
}
