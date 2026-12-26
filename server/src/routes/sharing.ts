import { Conflict, Forbidden, Invalid, NotFound, RateLimited } from "../errors";
import { fail, forbidden, readBody, param, whoOf, type Ctx } from "../http";
import { Refusal } from "../services/billing";
import { validAccessMinutes } from "../services/access";
import * as accessRequests from "../services/accessRequests";
import * as invitations from "../services/invitations";
import { giveToken } from "../services/keys";
import { createToken, revokeToken } from "../services/serviceTokens";

// POST /projects/:id/environments/:env/service-tokens {name, permission, ttl_seconds}
export async function createServiceToken(c: Ctx) {
  const body = await readBody(c, { name: "string", permission: "string", ttl_seconds: "number" });
  if (!body?.name) return fail(c, 400, "invalid_request", "name required");
  try {
    const deps = c.env.deps;
    const { TokenID, ...token } = await createToken(
      deps.db, c.get("userId"), param(c, "id"), param(c, "env"), body.name, body.permission || "read", body.ttl_seconds,
    );
    // The token gets its own envelopes now, from the creator's access; if that fails it gets them the
    // first time it is used, while escrow lasts.
    for (const scope of [{ kind: "environment" as const, id: param(c, "env") }, { kind: "project" as const, id: param(c, "id") }]) {
      await giveToken(deps, whoOf(c), scope, TokenID, token.Value).catch(() => {});
    }
    return c.json(token, 201);
  } catch (err) {
    if (err instanceof Forbidden) return forbidden(c);
    return fail(c, 409, "conflict", "token could not be created");
  }
}

// DELETE /service-tokens with the token to revoke in the X-Service-Token header.
export async function revokeServiceToken(c: Ctx) {
  const token = (c.req.header("X-Service-Token") ?? "").trim();
  if (!token) return fail(c, 400, "invalid_request", "service token required");
  try {
    await revokeToken(c.env.deps.db, c.get("userId"), token);
  } catch {
    return fail(c, 404, "not_found", "token not found");
  }
  return c.body(null, 204);
}

// GET /invitations/:token is public, so the accept page can show what the link is for before sign-in.
export async function previewInvitation(c: Ctx) {
  try {
    return c.json(await invitations.previewInvitation(c.env.deps, param(c, "token")));
  } catch (err) {
    if (err instanceof Forbidden) return fail(c, 404, "not_found", "invitation not found or expired");
    return fail(c, 500, "internal", "unable to load invitation");
  }
}

// POST /projects/:id/invitations {email, environment_id, permission, ttl_seconds}
export async function createInvitation(c: Ctx) {
  const body = await readBody(c, { email: "string", environment_id: "string", permission: "string", ttl_seconds: "number", access_minutes: "number?" });
  if (!body?.email) return fail(c, 400, "invalid_request", "email required");
  try {
    const invitation = await invitations.createInvitation(
      c.env.deps, c.get("userId"), param(c, "id"), body.environment_id, body.email, body.permission || "read", body.ttl_seconds, body.access_minutes,
    );
    return c.json(invitation, 201);
  } catch (err) {
    if (err instanceof Forbidden) return forbidden(c);
    if (err instanceof Refusal) return c.json(err, 402);
    if (err instanceof RateLimited) return fail(c, 429, "rate_limited", err.message);
    if (err instanceof Invalid) return fail(c, 400, "invalid_request", err.message);
    return fail(c, 400, "invalid_request", (err as Error).message);
  }
}

export async function updateCollaborator(c: Ctx) {
  const project = param(c, "id"), grant = param(c, "grantID");
  const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
  if (!uuid.test(project) || !uuid.test(grant)) return fail(c, 404, "not_found", "collaborator is unavailable");
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      (body.enabled === undefined && body.expires_in_minutes === undefined) ||
      (body.enabled !== undefined && typeof body.enabled !== "boolean") ||
      (body.expires_in_minutes !== undefined && !validAccessMinutes(body.expires_in_minutes))) {
    return fail(c, 400, "invalid_request", "set enabled or an expiry of 1–525600 whole minutes (null removes expiry)");
  }
  try {
    await invitations.updateCollaborator(c.env.deps, c.get("userId"), project, grant, {
      enabled: body.enabled, expiresInMinutes: body.expires_in_minutes,
    });
    return c.body(null, 204);
  } catch (err) {
    if (err instanceof NotFound) return fail(c, 404, "not_found", err.message);
    return fail(c, 500, "internal", "unable to update collaborator access");
  }
}

// POST /invitations/accept {token}
export async function acceptInvitation(c: Ctx) {
  const body = await readBody(c, { token: "string" });
  if (!body?.token) return fail(c, 400, "invalid_request", "token required");
  try {
    await invitations.acceptInvitation(c.env.deps, c.get("userId"), body.token);
  } catch (err) {
    if (err instanceof Refusal) {
      err.message = "this invitation can't be accepted yet: the organization that sent it needs to update its plan";
      return c.json(err, 402);
    }
    return fail(c, 403, "forbidden", "invitation invalid or expired");
  }
  return c.body(null, 204);
}

// GET /projects/:id/collaborators
export async function listCollaborators(c: Ctx) {
  try {
    return c.json(await invitations.listCollaborators(c.env.deps, c.get("userId"), param(c, "id")));
  } catch (err) {
    if (err instanceof Forbidden) return forbidden(c);
    return fail(c, 500, "internal", "unable to load collaborators");
  }
}

// DELETE /projects/:id/invitations/:invitationID
export async function revokeInvitation(c: Ctx) {
  try {
    await invitations.revokeInvitation(c.env.deps, c.get("userId"), param(c, "id"), param(c, "invitationID"));
  } catch (err) {
    if (err instanceof Forbidden) return forbidden(c);
    return fail(c, 500, "internal", "unable to revoke invitation");
  }
  return c.body(null, 204);
}

// DELETE /projects/:id/collaborators/:grantID
export async function removeCollaborator(c: Ctx) {
  try {
    await invitations.removeCollaborator(c.env.deps, c.get("userId"), param(c, "id"), param(c, "grantID"));
  } catch (err) {
    if (err instanceof Forbidden) return forbidden(c);
    return fail(c, 500, "internal", "unable to remove collaborator");
  }
  return c.body(null, 204);
}

// POST /projects/:id/access-requests {environment_id}: someone without access asks for it.
export async function requestAccess(c: Ctx) {
  const body = await readBody(c, { environment_id: "string" });
  try {
    const request = await accessRequests.requestAccess(c.env.deps, c.get("userId"), param(c, "id"), body?.environment_id ?? "");
    return c.json({ id: request.id, status: "pending" }, request.created ? 201 : 200);
  } catch (err) {
    if (err instanceof NotFound) return fail(c, 404, "not_found", "project not found");
    if (err instanceof Conflict) return fail(c, 409, "already_has_access", err.message);
    if (err instanceof RateLimited) return fail(c, 429, "rate_limited", err.message);
    return fail(c, 500, "internal", "unable to request access");
  }
}

// GET /access-requests: open requests on the projects the caller manages.
export async function listAccessRequests(c: Ctx) {
  return c.json(await accessRequests.listRequests(c.env.deps, c.get("userId")));
}

// POST /access-requests/:requestID/approve {permission, environment_id}
export async function approveAccessRequest(c: Ctx) {
  const body = c.req.raw.body ? await readBody(c, { permission: "string", environment_id: "string", access_minutes: "number?" })
    : { permission: "read", environment_id: "", access_minutes: null };
  if (!body) return fail(c, 400, "invalid_request", "invalid access settings");
  try {
    await accessRequests.approveRequest(c.env.deps, c.get("userId"), param(c, "requestID"), body.permission || "read", body.environment_id, body.access_minutes);
  } catch (err) {
    return decisionFailed(c, err);
  }
  return c.body(null, 204);
}

// POST /access-requests/:requestID/deny
export async function denyAccessRequest(c: Ctx) {
  try {
    await accessRequests.denyRequest(c.env.deps, c.get("userId"), param(c, "requestID"));
  } catch (err) {
    return decisionFailed(c, err);
  }
  return c.body(null, 204);
}

function decisionFailed(c: Ctx, err: unknown) {
  if (err instanceof NotFound) return fail(c, 404, "not_found", "no open request with that id");
  if (err instanceof Forbidden) return forbidden(c);
  if (err instanceof Refusal) return c.json(err, 402);
  if (err instanceof Invalid) return fail(c, 400, "invalid_request", err.message);
  return fail(c, 500, "internal", "unable to decide the request");
}
