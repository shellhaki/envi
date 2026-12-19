import { clientIp, fail, isEmail, param, readBody, throttled, tooMany, type Ctx } from "../http";
import { noMailer } from "../mail";
import * as portal from "../services/vaultPortal";

export async function listInvites(c: Ctx) {
  const id = param(c, "id");
  const [db, owner] = [c.env.deps.db, c.get("userId")];
  const invites = portal.websiteIdPattern.test(id) ? await portal.listInvites(db, owner, id) : undefined;
  return invites ? c.json(invites) : fail(c, 404, "not_found", "Website not found.");
}

export async function invite(c: Ctx) {
  const id = param(c, "id");
  if (!portal.websiteIdPattern.test(id)) return fail(c, 404, "not_found", "Website not found.");
  const body = await readBody(c, { email: "string" });
  const email = body?.email.trim().toLowerCase() ?? "";
  if (email.length > 254 || !isEmail(email)) return fail(c, 400, "invalid_request", "Enter a valid contact email.");
  const deps = c.env.deps;
  const owner = c.get("userId");
  if (await throttled(c, `vault:invite:owner:${owner}`, 40, 3600)) return tooMany(c);
  if (deps.mailer === noMailer) return fail(c, 503, "mail_unavailable", "Email delivery is unavailable.");
  const record = await portal.getInvite(deps, owner, id, email);
  if (!record) return fail(c, 404, "not_found", "Publish the website before inviting a client.");
  if (await throttled(c, `vault:invite:send:${record.id}`, 1, 30)) return tooMany(c);
  try {
    const sent = await portal.sendInvite(deps, record, id);
    return sent ? c.json(sent, 201) : fail(c, 404, "not_found", "This invitation was revoked.");
  } catch {
    return fail(c, 503, "mail_unavailable", "Could not send the invitation. You can retry from the contacts list.");
  }
}

export async function revoke(c: Ctx) {
  const id = param(c, "id"), inviteId = param(c, "invite");
  if (!portal.websiteIdPattern.test(id) || !portal.websiteIdPattern.test(inviteId) ||
      !await portal.revokeInvite(c.env.deps.db, c.get("userId"), id, inviteId)) {
    return fail(c, 404, "not_found", "Invitation not found.");
  }
  return c.body(null, 204);
}

export async function requestCode(c: Ctx) {
  c.header("Cache-Control", "no-store");
  const id = param(c, "id"), body = await readBody(c, { email: "string" });
  const email = body?.email.trim().toLowerCase() ?? "";
  if (!portal.websiteIdPattern.test(id) || email.length > 254 || !isEmail(email)) {
    return fail(c, 400, "invalid_request", "Check the email address and handoff link.");
  }
  if (await throttled(c, `vault:code:ip:${clientIp(c)}`, 120, 3600) ||
      await throttled(c, `vault:code:website:${id}`, 60, 3600)) return tooMany(c);
  return c.json({ challenge: await portal.requestCode(c.env.deps, id, email) });
}

export async function verify(c: Ctx) {
  c.header("Cache-Control", "no-store");
  const id = param(c, "id"), body = await readBody(c, { challenge: "string", code: "string" });
  if (await throttled(c, `vault:verify:ip:${clientIp(c)}`, 240, 3600)) return tooMany(c);
  if (portal.websiteIdPattern.test(id) && body && portal.portalTokenPattern.test(body.challenge) && /^\d{6}$/.test(body.code)) {
    const session = await portal.verifyCode(c.env.deps, id, body.challenge, body.code);
    if (session) return c.json(session);
  }
  return fail(c, 400, "invalid_code", "That code is invalid or expired. Request a new code if needed.");
}

function bearer(c: Ctx) {
  return c.req.header("Authorization")?.replace(/^Bearer /, "") ?? "";
}

export async function read(c: Ctx) {
  c.header("Cache-Control", "no-store");
  const id = param(c, "id"), token = bearer(c);
  if (portal.websiteIdPattern.test(id) && portal.portalTokenPattern.test(token)) {
    const result = await portal.readPortal(c.env.deps, id, token);
    if (result) return c.json(result);
  }
  return fail(c, 401, "unauthenticated", "Verify your invited email address to open this handoff.");
}

export async function logout(c: Ctx) {
  c.header("Cache-Control", "no-store");
  const id = param(c, "id"), token = bearer(c);
  if (portal.websiteIdPattern.test(id) && portal.portalTokenPattern.test(token)) {
    await portal.endPortal(c.env.deps.db, id, token);
  }
  return c.body(null, 204);
}
