import { loadUser } from "./api/index.js";

export const routes = {
  "GET /users/:id": (params) => loadUser(Number(params.id)),
};
