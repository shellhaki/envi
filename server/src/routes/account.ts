import { Forbidden, Invalid, KeyMissing, NotFound, RateLimited } from "../errors";
import { fail, forbidden, readBody, param, type Ctx } from "../http";
import { newRecoveryKey } from "../services/keys";
import * as twoFactor from "../services/twoFactor";
import { createKey, DEFAULT_LIFETIME_SECONDS, listKeys, revokeKey } from "../services/apiKeys";
import { listEvents, listProjectEvents } from "../services/audit";
import { enviAuthOn } from "../services/enviAuth";
import { roleOf } from "../services/members";
import { changeProfile, readProfile } from "../services/profile";

// GET /me returns the signed-in user, their personal organization, and their role on a self-hosted instance.
export async function me(c: Ctx) {
  const row = await c.env.deps.db
    .one(
      `SELECT u.id AS "ID", u.email AS "Email", u.auth_id, o.id AS "OrganizationID",
              u.onboarded_at IS NOT NULL AS "Onboarded",
              u.password_set_at IS NOT NULL AS "PasswordSet",
              u.password_is_default AS "DefaultPassword",
              u.totp_enabled_at IS NOT NULL AS "TwoFactor",
              EXISTS (SELECT 1 FROM user_keys k WHERE k.user_id = u.id AND k.private_by_recovery IS NOT NULL) AS "HasRecoveryKey",
              u.remember_devices AS "RememberDevices",
              COALESCE((to_jsonb(u)->>'email_notifications')::boolean,true) AS "EmailNotifications",
              COALESCE((to_jsonb(u)->>'push_notifications')::boolean,true) AS "PushNotifications"
         FROM users u
         JOIN memberships m ON m.user_id = u.id
         JOIN organizations o ON o.id = m.org_id AND o.type = 'personal'
        WHERE u.id = $1`,
      [c.get("userId") || null],
    )
    .catch((error: { code?: string }) => {
      console.error("account lookup failed", /^[0-9A-Z]{5}$/.test(error?.code ?? "") ? error.code : "unknown");
      return undefined;
    });
  if (!row) return fail(c, 500, "internal", "account unavailable");
  // Older databases may still be rolling out migration 040. Missing consent
  // must disable automatic task access without blocking account lookup.
  if (row.AutoApproveAgentTasks == null) {
    console.warn("account: missing agent task preference (migration 040)");
    row.AutoApproveAgentTasks = false;
  }
  // KeyInSession: whether this session holds the user's key (signed in with a password), which opening
  // values under data keys needs.
  const { auth_id: authId, ...account } = row;
  const { deps } = c.env;
  const [role, profile] = await Promise.all([roleOf(deps, c.get("userId")), authId && enviAuthOn(deps) ? readProfile(deps, authId as string) : null]);
  return c.json({ ...account, Username: profile?.username ?? null, Picture: profile?.picture ?? null, Role: role, KeyInSession: Boolean(c.get("userKey")) });
}

// About 700 KB of picture; the dashboard shrinks pictures well below that before it sends them.
const MAX_PICTURE_TEXT = 1_000_000;

// saveProfile changes a username or picture at Envi Auth, for a person's own session only.
async function saveProfile(c: Ctx, what: "username" | "picture", value: string) {
  const { deps } = c.env;
  const userId = c.get("userId");
  if (!userId || c.get("userPermission")) return fail(c, 403, "forbidden", "Session required");
  const row = enviAuthOn(deps) ? await deps.db.one(`SELECT auth_id FROM users WHERE id = $1`, [userId]) : null;
  if (!row?.auth_id) return fail(c, 404, "not_found", "this account has no Envi profile");
  const refused = await changeProfile(deps, row.auth_id as string, what, value);
  return refused ? fail(c, refused.status, refused.code, refused.message) : c.body(null, 204);
}

// PUT /me/username {username}: the name every Envi product shows.
export async function setUsername(c: Ctx) {
  const body = await readBody(c, { username: "string" });
  if (!body?.username) return fail(c, 400, "invalid_request", "username required");
  return saveProfile(c, "username", body.username);
}

// PUT /me/picture {picture}: a PNG, JPEG or WebP as base64url.
export async function setPicture(c: Ctx) {
  const body = await readBody(c, { picture: "string" });
  if (!body?.picture) return fail(c, 400, "invalid_request", "picture required");
  if (body.picture.length > MAX_PICTURE_TEXT) return fail(c, 413, "too_large", "That picture is too big. Choose a smaller one.");
  return saveProfile(c, "picture", body.picture);
}

// DELETE /me/picture goes back to initials.
export const removePicture = (c: Ctx) => saveProfile(c, "picture", "");

function keyFailure(c: Ctx, err: unknown) {
  if (err instanceof KeyMissing) return fail(c, 409, "password_session_required", err.message);
  if (err instanceof RateLimited) return fail(c, 429, "rate_limited", err.message);
  if (err instanceof Invalid) return fail(c, 400, "invalid_request", err.message);
  if (err instanceof Forbidden) return fail(c, 403, "invalid_code", err.message);
  throw err;
}

// GET /me/salt returns the salt and Argon2id settings for your own password, so this device can derive
// its keys (to prove the current password when changing it). 404 without a password of your own.
export async function mySalt(c: Ctx) {
  const row = await c.env.deps.db.one(
    `SELECT password_salt, kdf_memory, kdf_passes, kdf_parallelism FROM users WHERE id = $1 AND auth_key_hash IS NOT NULL`,
    [c.get("userId")],
  );
  if (!row?.password_salt) return fail(c, 404, "not_found", "this account has no password");
  return c.json({
    salt: Buffer.from(row.password_salt).toString("base64url"),
    kdf: { memory: row.kdf_memory, passes: row.kdf_passes, parallelism: row.kdf_parallelism },
  });
}

// POST /me/recovery-key makes a new recovery key (the old one stops working) and returns it once.
export async function replaceRecoveryKey(c: Ctx) {
  const userKey = c.get("userKey");
  if (!userKey) return fail(c, 409, "password_session_required", "sign in with your password to make a new recovery key");
  return c.json({ recovery_key: await newRecoveryKey(c.env.deps.db, c.get("userId"), userKey) });
}

// POST /me/totp/start: a new authenticator secret, as text and as an otpauth:// link for a QR code.
export async function startTotp(c: Ctx) {
  try {
    return c.json(await twoFactor.startTotp(c.env.deps, c.get("userId")));
  } catch (err) {
    return keyFailure(c, err);
  }
}

// POST /me/totp/confirm {code}: turns two-step sign-in on.
export async function confirmTotp(c: Ctx) {
  const body = await readBody(c, { code: "string" });
  if (!body?.code) return fail(c, 400, "invalid_request", "code required");
  try {
    await twoFactor.confirmTotp(c.env.deps, c.get("userId"), c.get("userKey") ?? null, body.code);
    return c.json({ two_factor: true });
  } catch (err) {
    return keyFailure(c, err);
  }
}

// POST /me/totp/disable {code}
export async function disableTotp(c: Ctx) {
  const body = await readBody(c, { code: "string" });
  if (!body?.code) return fail(c, 400, "invalid_request", "code required");
  try {
    await twoFactor.disableTotp(c.env.deps, c.get("userId"), c.get("userKey") ?? null, body.code);
  } catch (err) {
    return keyFailure(c, err);
  }
  return c.body(null, 204);
}

// PUT /me/security {remember_devices}: whether a device may skip the authenticator code for 30 days.
// Turning it off forgets every remembered device.
export async function updateSecurity(c: Ctx) {
  const body = await readBody(c, { remember_devices: "boolean" });
  if (!body) return fail(c, 400, "invalid_request", "remember_devices required");
  await twoFactor.setRememberDevices(c.env.deps.db, c.get("userId"), body.remember_devices);
  return c.body(null, 204);
}

// POST /me/onboarded marks the welcome screen done. Idempotent: running it
// twice changes nothing, and there is no body to validate.
export async function completeOnboarding(c: Ctx) {
  await c.env.deps.db.exec(`UPDATE users SET onboarded_at = COALESCE(onboarded_at, now()) WHERE id = $1`, [
    c.get("userId"),
  ]);
  return c.body(null, 204);
}

// POST /me/api-keys {name, permission, ttl_seconds}. The key's secret is only ever returned here.
// A missing ttl_seconds means the default lifetime; 0 means it never expires.
export async function createApiKey(c: Ctx) {
  const body = await readBody(c, { name: "string", permission: "string", ttl_seconds: "number?" });
  if (!body?.name) return fail(c, 400, "invalid_request", "name required");
  try {
    const key = await createKey(
      c.env.deps.db, c.get("userId"), body.name, body.permission || "read", body.ttl_seconds ?? DEFAULT_LIFETIME_SECONDS,
      c.get("userKey") ?? null,
    );
    return c.json(key, 201);
  } catch (err) {
    if (err instanceof Invalid) return fail(c, 400, "invalid_request", err.message);
    throw err;
  }
}

// GET /me/api-keys
export async function listApiKeys(c: Ctx) {
  try {
    return c.json(await listKeys(c.env.deps.db, c.get("userId")));
  } catch {
    return fail(c, 500, "internal", "unable to list api keys");
  }
}

// DELETE /me/api-keys/:id
export async function revokeApiKey(c: Ctx) {
  try {
    await revokeKey(c.env.deps.db, c.get("userId"), param(c, "id"));
  } catch (err) {
    if (err instanceof NotFound) return fail(c, 404, "not_found", "api key not found");
    return fail(c, 500, "internal", "unable to revoke api key");
  }
  return c.body(null, 204);
}

// GET /orgs/:id/audit-events
export async function listAuditEvents(c: Ctx) {
  try {
    return c.json(await listEvents(c.env.deps.db, c.get("userId"), param(c, "id")));
  } catch (err) {
    if (err instanceof Forbidden) return forbidden(c);
    return fail(c, 500, "internal", "audit events unavailable");
  }
}

// GET /projects/:id/audit-events
export async function projectAuditEvents(c: Ctx) {
  const projectId = param(c, "id");
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(projectId))
    return fail(c, 400, "invalid", "Select a valid project.");
  try {
    return c.json(await listProjectEvents(c.env.deps.db, c.get("userId"), projectId));
  } catch (err) {
    if (err instanceof Forbidden) return forbidden(c);
    return fail(c, 500, "internal", "Project activity is unavailable. Try again.");
  }
}

// PUT /me/notifications {email?, push?}: notification switches, on by default.
export async function updateNotifications(c: Ctx) {
  const user = c.get("userId");
  if (!user || c.get("userPermission")) return fail(c, 403, "forbidden", "Session required");
  const body = await c.req.json().catch(() => null);
  if (!body || (body.email !== undefined && typeof body.email !== "boolean") ||
      (body.push !== undefined && typeof body.push !== "boolean") ||
      (body.email === undefined && body.push === undefined))
    return fail(c, 400, "invalid_request", "email or push required");
  if (body.email !== undefined)
    await c.env.deps.db.exec("UPDATE users SET email_notifications=$2 WHERE id=$1", [user, body.email]);
  if (body.push !== undefined)
    await c.env.deps.db.exec("UPDATE users SET push_notifications=$2 WHERE id=$1", [user, body.push]);
  return c.body(null, 204);
}
