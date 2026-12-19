import { fail, param, readBody, type Ctx } from "../http";
import * as personal from "../services/vaultPersonal";

const idPattern = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const missing = (c: Ctx) => fail(c, 404, "not_found", "Sample item not found.");

export async function list(c: Ctx) {
  return c.json({ items: await personal.list(c.env.deps.db, c.get("userId")), catalog: personal.catalog() });
}

export async function create(c: Ctx) {
  const body = await readBody(c, { sample_key: "string" });
  if (!body || !personal.isExample(body.sample_key)) {
    return fail(c, 400, "invalid_request", "Choose a fictional sample from the catalog.");
  }
  const item = await personal.add(c.env.deps.db, c.get("userId"), body.sample_key);
  return c.json(item, 201);
}

export async function detail(c: Ctx) {
  const id = param(c, "id");
  if (!idPattern.test(id)) return missing(c);
  const item = await personal.detail(c.env.deps.db, c.get("userId"), id);
  return item ? c.json(item) : missing(c);
}

export async function reveal(c: Ctx) {
  const id = param(c, "id");
  if (!idPattern.test(id)) return missing(c);
  const value = await personal.reveal(c.env.deps.db, c.get("userId"), id);
  return value ? c.json(value) : missing(c);
}

export async function remove(c: Ctx) {
  const id = param(c, "id");
  if (!idPattern.test(id) || !await personal.remove(c.env.deps.db, c.get("userId"), id)) return missing(c);
  return c.body(null, 204);
}
