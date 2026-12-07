import { fetchUserData } from "./api/index.js";

export const routes = {
  "GET /users/:id": (params) => fetchUserData(Number(params.id)),
};
