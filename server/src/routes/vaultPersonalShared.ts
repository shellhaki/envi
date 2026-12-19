import { fail, isEmail, param, readBody, throttled, tooMany, type Ctx } from "../http";
import { noMailer } from "../mail";
import { isExample, sampleDetail, samplePassword, sampleSummary } from "../services/vaultPersonal";
import * as shared from "../services/vaultPersonalShared";

const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const missing = (c: Ctx) => fail(c, 404, "not_found", "Shared vault, invitation or item not found.");
const viewer = (c: Ctx) => fail(c, 403, "forbidden", "Only owners and editors can change shared items.");

export async function list(c: Ctx) {
  return c.json(await shared.listVaults(c.env.deps.db, c.get("userId")));
}

export async function create(c: Ctx) {
  const body = await readBody(c, { name: "string" });
  const name = body?.name.trim() ?? "";
  if (!name || name.length > 80) return fail(c, 400, "invalid_request", "Enter a vault name of up to 80 characters.");
  return c.json(await shared.createVault(c.env.deps.db, c.get("userId"), name), 201);
}

export async function detail(c: Ctx) {
  const id = param(c, "id");
  if (!uuid.test(id)) return missing(c);
  const result = await shared.vaultDetail(c.env.deps.db, c.get("userId"), id, c.env.deps.now());
  return result ? c.json(result) : missing(c);
}

export async function invite(c: Ctx) {
  const id = param(c, "id");
  if (!uuid.test(id)) return missing(c);
  const body = await readBody(c, { email: "string", role: "string" });
  const email = body?.email.trim().toLowerCase() ?? "";
  if (!body || !isEmail(email) || email.length > 254 || (body.role !== "viewer" && body.role !== "editor")) {
    return fail(c, 400, "invalid_request", "Enter a valid email and choose Viewer or Editor.");
  }
  const deps = c.env.deps, user = c.get("userId");
  if (await throttled(c, `personal:invite:sender:${user}`, 40, 3600) ||
      await throttled(c, `personal:invite:send:${user}:${id}:${email}`, 1, 30)) return tooMany(c);
  if (deps.mailer === noMailer) return fail(c, 503, "mail_unavailable", "Email delivery is unavailable.");
  try {
    const sent = await shared.inviteContact(deps, user, id, email, body.role);
    return sent ? c.body(null, 204) : fail(c, 409, "invite_not_sent", "Could not invite this address. Check ownership or existing access.");
  } catch {
    return fail(c, 503, "mail_unavailable", "Could not send the invitation. Try again.");
  }
}

export async function accept(c: Ctx) {
  const id = param(c, "id");
  const body = await readBody(c, { code: "string" });
  const code = body?.code.trim() ?? "";
  if (!uuid.test(id) || !/^\d{8}$/.test(code)) return fail(c, 400, "invalid_request", "Enter the eight-digit invitation code.");
  const user = c.get("userId");
  if (await throttled(c, `personal:invite:claim:${user}:${id}`, 8, 900)) return tooMany(c);
  const claimed = await shared.acceptInvite(c.env.deps, user, id, code);
  return claimed ? c.body(null, 204) : fail(c, 400, "invalid_invite", "The invitation code is invalid or expired. Use the invited Envi account.");
}

export async function revoke(c: Ctx) {
  const id = param(c, "id"), invitation = param(c, "invite");
  if (!uuid.test(id) || !uuid.test(invitation)) return missing(c);
  return await shared.revokeAccess(c.env.deps.db, c.get("userId"), id, invitation) ? c.body(null, 204) : missing(c);
}

export async function shareItem(c: Ctx) {
  const id = param(c, "id");
  const body = await readBody(c, { private_item_id: "string" });
  if (!uuid.test(id) || !body || !uuid.test(body.private_item_id)) return missing(c);
  const item = await shared.shareSample(c.env.deps.db, c.get("userId"), id, body.private_item_id);
  if (item === "forbidden") return viewer(c);
  return item && isExample(item.sample_key) ? c.json(sampleSummary(item), 201) : missing(c);
}

async function ownedSharedItem(c: Ctx) {
  const id = param(c, "id"), item = param(c, "item");
  if (!uuid.test(id) || !uuid.test(item)) return undefined;
  const row = await shared.sharedItem(c.env.deps.db, c.get("userId"), id, item);
  return row && isExample(row.sample_key) ? row : undefined;
}

export async function item(c: Ctx) {
  const row = await ownedSharedItem(c);
  return row ? c.json(sampleDetail(row)) : missing(c);
}

export async function reveal(c: Ctx) {
  const row = await ownedSharedItem(c);
  const password = row && samplePassword(row);
  return password ? c.json(password) : missing(c);
}

export async function remove(c: Ctx) {
  const id = param(c, "id"), item = param(c, "item");
  if (!uuid.test(id) || !uuid.test(item)) return missing(c);
  const removed = await shared.removeSample(c.env.deps.db, c.get("userId"), id, item);
  if (removed === "forbidden") return viewer(c);
  return removed ? c.body(null, 204) : missing(c);
}
