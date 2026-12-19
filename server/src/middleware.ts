import type { MiddlewareHandler } from "hono";
import { normaliseEmail } from "./config";
import type { AppEnv } from "./deps";
import { route, type Ctx } from "./http";
import * as admin from "./services/admin";
import { projectOfEnvironment } from "./services/projects";
import { userForAccessToken } from "./services/sessions";
import { authenticateToken } from "./services/serviceTokens";
import { deriveKey } from "./envelope";
import { PURPOSE } from "./services/keys";

type Middleware = MiddlewareHandler<AppEnv>;

// signedIn accepts a user's access token or a service token, and answers 401 to anything else.
export const signedIn: Middleware = async (c, next) => {
  const { db } = c.env.deps;
  const token = (c.req.header("Authorization") ?? "").replace(/^Bearer /, "");

  const user = await userForAccessToken(db, token);
  if (user) {
    const reason = blockedByCeiling(c, user.permission);
    if (reason) return c.json({ code: "insufficient_permission", error: reason }, 403);
    c.set("userId", user.userId);
    c.set("userPermission", user.permission);
    c.set("userKey", user.userKey);
    return next();
  }

  const service = await authenticateToken(db, token);
  if (service) {
    // A service token reads and writes its environment's secrets and nothing else.
    if (!SERVICE_TOKEN_ROUTES.has(route(c))) return c.json({ code: "forbidden", error: "a service token can't use this" }, 403);
    c.set("serviceId", service.serviceId);
    c.set("serviceEnv", service.envId);
    c.set("servicePermission", service.permission);
    c.set("tokenId", service.tokenId);
    c.set("tokenKey", deriveKey(token, PURPOSE.token));
    return next();
  }
  return c.json({ code: "unauthenticated", error: "authentication required" }, 401);
};

// The routes a service token may call. Anything else, including any route added later, is refused.
// Client-snapshot GET stays person-only in its handler; PUT admits write-keyed tokens like the
// server-side snapshot write.
const SERVICE_TOKEN_ROUTES = new Set([
  "/environments/:id/secrets",
  "/environments/:id/secrets/snapshot",
  "/environments/:id/secrets/client-snapshot",
  "/environments/:id/secrets/:key",
  "/environments/:id/secrets/:key/rotate",
  "/environments/:id/secrets/:key/rotation",
  "/values",
  "/kv",
]);

// The routes a write API key may change things through: projects, environments and their values.
// Reads are open to it; every other write (access, credentials, billing, any route added later) is refused.
const WRITE_KEY_ROUTES = new Set([
  "/projects",
  "/projects/:id",
  "/projects/:id/environments",
  "/environments/:id",
  "/environments/:id/secrets",
  "/environments/:id/secrets/snapshot",
  "/environments/:id/secrets/:key",
  "/environments/:id/secrets/:key/rotate",
  "/environments/:id/secrets/:key/rotation",
  "/kv",
]);

// blockedByCeiling enforces the limit an API key puts on its session, returning why it refuses or "".
// A read key may only read; a write key may only write through WRITE_KEY_ROUTES.
function blockedByCeiling(c: Ctx, ceiling: string): string {
  const reading = c.req.method === "GET" || c.req.method === "HEAD";
  if (ceiling === "read" && !reading) return "this api key is read-only";
  if (ceiling === "write" && !reading && !WRITE_KEY_ROUTES.has(route(c))) return "this api key may not manage access or credentials";
  return "";
}

// operator lets through only operators (ENVI_ADMINS or the operators table). Everyone else gets an empty 404.
export const operator: Middleware = async (c, next) => {
  const { db, config } = c.env.deps;
  const userId = c.get("userId");
  if (!userId) return c.body(null, 404);
  const user = await db.one(`SELECT email FROM users WHERE id = $1`, [userId]).catch(() => undefined);
  if (!user) return c.body(null, 404);
  const role = await admin.roleFor(db, user.email, config.admins);
  if (!role) return c.body(null, 404);
  c.set("operatorRole", role);
  c.set("operatorEmail", normaliseEmail(user.email));
  return next();
};

// canManage lets through admins only (not announcers).
export const canManage: Middleware = (c, next) => (admin.mayManage(c.get("operatorRole")) ? next() : Promise.resolve(c.body(null, 404)));

// canAnnounce lets through admins and announcers.
export const canAnnounce: Middleware = (c, next) => (admin.mayAnnounce(c.get("operatorRole")) ? next() : Promise.resolve(c.body(null, 404)));

// announceChanges tells the apps watching a project after a write to it succeeds, so they refresh at
// once. The message says only that something changed; apps fetch what they may see as usual.
export const announceChanges: Middleware = async (c, next) => {
  const { live, db, background } = c.env.deps;
  if (!live || c.req.method === "GET" || c.req.method === "HEAD") return next();
  const [, kind, id] = c.req.path.split("/");
  // Looked up before the write, since deleting an environment removes the row.
  const projectId = kind === "projects" && id ? id : kind === "environments" && id ? await projectOfEnvironment(db, id) : "";
  await next();
  if (projectId && c.res.status < 400) background(live.changed(projectId));
};
