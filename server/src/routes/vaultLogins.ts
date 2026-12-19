import { clientIp, fail, param, readBody, throttled, tooMany, type Ctx } from "../http";
import { portalTokenPattern, websiteIdPattern } from "../services/vaultPortal";
import * as logins from "../services/vaultLogins";

const validId = (id: string) => websiteIdPattern.test(id);
const missing = (c: Ctx) => fail(c, 404, "not_found", "Website, sample login or invitation not found.");

export async function list(c: Ctx) {
  const id = param(c, "id");
  if (!validId(id)) return missing(c);
  const rows = await logins.listLogins(c.env.deps.db, c.get("userId"), id);
  return rows ? c.json(rows) : missing(c);
}

export async function create(c: Ctx) {
  const id = param(c, "id");
  if (!validId(id)) return missing(c);
  const body = await readBody(c, { label: "string" });
  const label = body?.label.trim() ?? "";
  if (!label || label.length > 120) return fail(c, 400, "invalid_request", "Enter a sample login name up to 120 characters.");
  const row = await logins.createLogin(c.env.deps.db, c.get("userId"), id, label);
  return row ? c.json({ ...row, username: logins.sampleUsername, shared_with: [] }, 201) : missing(c);
}

export async function share(c: Ctx) {
  const id = param(c, "id"), login = param(c, "login");
  const body = await readBody(c, { invite_id: "string" });
  if (!validId(id) || !validId(login) || !body || !validId(body.invite_id)) return missing(c);
  const row = await logins.grantLogin(c.env.deps.db, c.get("userId"), id, login, body.invite_id);
  return row ? c.body(null, 204) : missing(c);
}

export async function revoke(c: Ctx) {
  const id = param(c, "id"), login = param(c, "login"), invite = param(c, "invite");
  if (!validId(id) || !validId(login) || !validId(invite)) return missing(c);
  const deleted = await logins.revokeLogin(c.env.deps.db, c.get("userId"), id, login, invite);
  return deleted ? c.body(null, 204) : missing(c);
}

function portalInput(c: Ctx) {
  c.header("Cache-Control", "no-store");
  const token = c.req.header("Authorization")?.replace(/^Bearer /, "") ?? "";
  const website = param(c, "id"), login = param(c, "login");
  return validId(website) && validId(login) && portalTokenPattern.test(token) ? { token, website, login } : null;
}

function purposeOf(value?: string): logins.Purpose | null {
  return value === "copy" || value === "reveal" ? value : null;
}

export async function requestCode(c: Ctx) {
  const input = portalInput(c);
  const body = await readBody(c, { purpose: "string" });
  const purpose = purposeOf(body?.purpose);
  if (!input || !purpose) return fail(c, 400, "invalid_request", "Choose a shared login action.");
  if (await throttled(c, `vault:login-confirm:ip:${clientIp(c)}`, 120, 3600)) return tooMany(c);
  const result = await logins.requestLoginCode(c.env.deps, input.website, input.login, input.token, purpose);
  if (result === "limited") return tooMany(c);
  if (result === "unavailable") return fail(c, 503, "mail_unavailable", "Could not send a verification code. Try again.");
  if (result === "denied") return fail(c, 403, "forbidden", "You no longer have access to this login.");
  return c.json(result);
}

export async function confirm(c: Ctx) {
  const input = portalInput(c);
  const body = await readBody(c, { purpose: "string", challenge: "string", code: "string" });
  const purpose = purposeOf(body?.purpose);
  if (await throttled(c, `vault:login-confirm:verify-ip:${clientIp(c)}`, 240, 3600)) return tooMany(c);
  if (input && body && purpose && portalTokenPattern.test(body.challenge) && /^\d{6}$/.test(body.code)) {
    const result = await logins.confirmLoginCode(c.env.deps, input.website, input.login, input.token, purpose, body.challenge, body.code);
    if (result) return c.json(result);
  }
  return fail(c, 400, "invalid_code", "That code is invalid or expired, or the login is no longer shared.");
}
