import { Forbidden } from "../errors";
import { fail, readBody, param, type Ctx } from "../http";
import { roleOf } from "../services/members";
import * as projects from "../services/projects";

// POST /projects {org_id, name, description?, kind?} — every project is a
// normal project. Legacy kind 'local' also creates its file-encryption key
// up front (for CLI-encrypted .env files); other projects add one later via
// POST /projects/:id/file-key.
export async function createProject(c: Ctx) {
  const body = await readBody(c, { org_id: "string", name: "string", description: "string", kind: "string" });
  if (!body?.org_id || !body.name) return fail(c, 400, "invalid_request", "org_id and name required");
  const kind = body.kind || "cloud";
  if (kind !== "cloud" && kind !== "local") return fail(c, 400, "invalid_request", "kind must be cloud or local");
  let fileKeySealed: Buffer | null = null;
  if (kind === "local") {
    const material = c.env.deps.config.preloginSecret || c.env.deps.config.encryptionKey;
    if (!material) return fail(c, 500, "internal", "file keys are not configured on this server");
    const key = crypto.getRandomValues(new Uint8Array(32));
    fileKeySealed = await projects.sealFileKey(material, key);
  }
  if (c.env.deps.users && (await roleOf(c.env.deps, c.get("userId"))) !== "admin") {
    return fail(c, 403, "forbidden", "on this instance, only the admin creates projects");
  }
  try {
    return c.json(await projects.createProject(c.env.deps.db, c.get("userId"), body.org_id, body.name, body.description, { kind, fileKeySealed }), 201);
  } catch (err) {
    if (err instanceof Forbidden) return fail(c, 403, "forbidden", "forbidden");
    return fail(c, 409, "conflict", "project could not be created");
  }
}

// GET /projects
export async function listProjects(c: Ctx) {
  try {
    if (c.req.query("summary") === "counts") {
      c.header("Cache-Control", "no-store");
      return c.json({ secrets: await projects.visibleSecretCount(c.env.deps.db, c.get("userId")) });
    }
    return c.json(await projects.listProjects(c.env.deps.db, c.get("userId")));
  } catch {
    return fail(c, 500, "internal", "projects unavailable");
  }
}

// PATCH /projects/:id {name, description}
export async function updateProject(c: Ctx) {
  const body = await readBody(c, { name: "string", description: "string" });
  const name = body?.name?.trim();
  if (!name) return fail(c, 400, "invalid_request", "name required");
  try { return c.json(await projects.updateProject(c.env.deps.db, c.get("userId"), param(c, "id"), name, body?.description ?? "")); }
  catch (err) {
    if (err instanceof Forbidden) return fail(c, 403, "forbidden", "only an owner or admin can change this project");
    return fail(c, 409, "conflict", "project could not be updated");
  }
}

// DELETE /projects/:id removes the project and everything in it.
export async function deleteProject(c: Ctx) {
  try {
    await projects.deleteProject(c.env.deps.db, c.get("userId"), param(c, "id"));
  } catch (err) {
    if (err instanceof Forbidden) return fail(c, 403, "forbidden", "only an owner or admin can delete this project");
    return fail(c, 500, "internal", "project could not be deleted");
  }
  return c.body(null, 204);
}

// GET /projects/:id/file-key returns the project's file-encryption key
// (base64), for the CLI to encrypt/decrypt .env files locally. Anyone who
// can view the project may fetch it; every fetch is audit-logged.
export async function fileKey(c: Ctx) {
  const material = c.env.deps.config.preloginSecret || c.env.deps.config.encryptionKey;
  if (!material) return fail(c, 500, "internal", "file keys are not configured on this server");
  try {
    const row = await projects.projectFileKey(c.env.deps.db, c.get("userId"), param(c, "id"));
    if (!row?.sealed) return fail(c, 404, "not_found", "this project has no file key");
    const key = await projects.openFileKey(material, row.sealed);
    await projects.auditFileKey(c.env.deps.db, c.get("userId"), param(c, "id"), "file_key.read");
    return c.json({ key: Buffer.from(key).toString("base64") });
  } catch (err) {
    if (err instanceof Forbidden) return fail(c, 403, "forbidden", "forbidden");
    return fail(c, 500, "internal", "file key unavailable");
  }
}

// POST /projects/:id/file-key creates the project's file-encryption key if
// it has none (manage permission), audit-logged, and returns it. Calling it
// again returns the existing key, so encrypt/decrypt keeps working.
export async function createFileKey(c: Ctx) {
  const material = c.env.deps.config.preloginSecret || c.env.deps.config.encryptionKey;
  if (!material) return fail(c, 500, "internal", "file keys are not configured on this server");
  try {
    const fresh = crypto.getRandomValues(new Uint8Array(32));
    const created = await projects.setFileKey(
      c.env.deps.db, c.get("userId"), param(c, "id"), await projects.sealFileKey(material, fresh),
    );
    const row = await projects.projectFileKey(c.env.deps.db, c.get("userId"), param(c, "id"));
    if (!row?.sealed) return fail(c, 404, "not_found", "this project has no file key");
    const key = await projects.openFileKey(material, row.sealed);
    await projects.auditFileKey(c.env.deps.db, c.get("userId"), param(c, "id"), created ? "file_key.create" : "file_key.read");
    return c.json({ key: Buffer.from(key).toString("base64") }, created ? 201 : 200);
  } catch (err) {
    if (err instanceof Forbidden) return fail(c, 403, "forbidden", "forbidden");
    return fail(c, 500, "internal", "file key unavailable");
  }
}

// POST /projects/:id/environments {name, is_production}
export async function createEnvironment(c: Ctx) {
  const body = await readBody(c, { name: "string", is_production: "boolean" });
  if (!body?.name) return fail(c, 400, "invalid_request", "name required");
  try {
    const env = await projects.createEnvironment(c.env.deps.db, c.get("userId"), param(c, "id"), body.name, body.is_production);
    return c.json(env, 201);
  } catch (err) {
    if (err instanceof Forbidden) return fail(c, 403, "forbidden", "forbidden");
    return fail(c, 409, "conflict", "environment could not be created");
  }
}

// GET /projects/:id/environments
export async function listEnvironments(c: Ctx) {
  try {
    return c.json(await projects.listEnvironments(c.env.deps.db, c.get("userId"), param(c, "id")));
  } catch (err) {
    if (err instanceof Forbidden) return fail(c, 403, "forbidden", "forbidden");
    return fail(c, 500, "internal", "environments unavailable");
  }
}

// GET /projects/:id/keys lists the secret names in each environment you can see, without values.
export async function listKeys(c: Ctx) {
  try {
    return c.json(await projects.listKeyNames(c.env.deps.db, c.get("userId"), param(c, "id")));
  } catch (err) {
    if (err instanceof Forbidden) return fail(c, 403, "forbidden", "forbidden");
    return fail(c, 500, "internal", "secret names unavailable");
  }
}

// PATCH /environments/:id {name, is_production}
export async function updateEnvironment(c: Ctx) {
  const body = await readBody(c, { name: "string", is_production: "boolean" });
  if (!body?.name) return fail(c, 400, "invalid_request", "name required");
  try {
    const env = await projects.updateEnvironment(c.env.deps.db, c.get("userId"), param(c, "id"), body.name, body.is_production);
    return c.json(env);
  } catch (err) {
    if (err instanceof Forbidden) return fail(c, 403, "forbidden", "only an owner or admin can change this environment");
    return fail(c, 409, "conflict", "environment could not be updated");
  }
}

// DELETE /environments/:id removes the environment and its secrets.
export async function deleteEnvironment(c: Ctx) {
  try {
    await projects.deleteEnvironment(c.env.deps.db, c.get("userId"), param(c, "id"));
  } catch (err) {
    if (err instanceof Forbidden) return fail(c, 403, "forbidden", "only an owner or admin can delete this environment");
    return fail(c, 500, "internal", "environment could not be deleted");
  }
  return c.body(null, 204);
}

// GET /projects/:id/live opens a WebSocket that says "changed" whenever something in the project changes.
export async function live(c: Ctx) {
  const { live, db } = c.env.deps;
  if (!live) return fail(c, 501, "live_unavailable", "this server has no live updates; poll instead");
  if (c.req.header("Upgrade")?.toLowerCase() !== "websocket") return fail(c, 426, "upgrade_required", "open this as a WebSocket");
  const projectId = param(c, "id");
  if (!(await projects.canView(db, c.get("userId"), projectId).catch(() => false))) return fail(c, 403, "forbidden", "forbidden");
  return live.connect(projectId, c.req.raw);
}
