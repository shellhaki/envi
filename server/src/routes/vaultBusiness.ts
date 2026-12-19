import { isUniqueViolation, type Queryable } from "../db";
import { fail, isEmail, param, readBody, throttled, tooMany, type Ctx } from "../http";
import * as business from "../services/vaultBusiness";
import * as invites from "../services/vaultBusinessInvites";
import { noMailer } from "../mail";
import { listBusinessActivity, recordBusinessActivity } from "../services/vaultBusinessActivity";

const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const missing = (c: Ctx) => fail(c, 404, "not_found", "Company, vault or record not found.");
const forbidden = (c: Ctx) => fail(c, 403, "forbidden", "Your role does not allow this action.");
const invalid = (c: Ctx, text: string) => fail(c, 400, "invalid_request", text);

async function companyRoute(c: Ctx, work: (tx: Queryable, company: business.Company, user: string) => Promise<Response>, ownerOnly = false) {
  const id = param(c, "company"), user = c.get("userId");
  if (!uuid.test(id)) return missing(c);
  try {
    return await business.withCompany(c.env.deps.db, user, id, (tx, company) =>
      ownerOnly && !company.owner ? Promise.resolve(forbidden(c)) : work(tx, company, user),
    ) ?? missing(c);
  } catch (error) {
    if (isUniqueViolation(error)) return fail(c, 409, "conflict", "This name or record already exists.");
    throw error;
  }
}

type Vault = Awaited<ReturnType<typeof business.vaults>>[number];
async function vaultRoute(c: Ctx, work: (tx: Queryable, company: business.Company, vault: Vault, user: string) => Promise<Response>) {
  const id = param(c, "vault");
  if (!uuid.test(id)) return missing(c);
  return companyRoute(c, async (tx, company, user) => {
    const [vault] = await business.vaults(tx, company, user, id);
    return vault ? work(tx, company, vault, user) : missing(c);
  });
}

async function nameFrom(c: Ctx) {
  const name = (await readBody(c, { name: "string" }))?.name.trim() ?? "";
  return name.length > 0 && name.length <= 80 ? name : undefined;
}

export async function list(c: Ctx) {
  return c.json(await business.listCompanies(c.env.deps.db, c.get("userId")));
}

export async function create(c: Ctx) {
  const name = await nameFrom(c);
  if (!name) return invalid(c, "Enter a company name up to 80 characters.");
  return c.json(await business.createCompany(c.env.deps.db, c.get("userId"), name), 201);
}

export async function detail(c: Ctx) {
  return companyRoute(c, async (tx, company, user) => c.json(await business.companyDetail(tx, company, user)));
}

export async function activity(c: Ctx) {
  const before = c.req.query("before");
  if (before !== undefined && (!/^[1-9]\d{0,18}$/.test(before) || BigInt(before) > 9223372036854775807n)) {
    return invalid(c, "Invalid activity cursor.");
  }
  return companyRoute(c, async (tx, company) => c.json(await listBusinessActivity(tx, company.id, before ?? null)), true);
}

export async function invitePerson(c: Ctx) {
  const id = param(c, "company");
  const email = (await readBody(c, { email: "string" }))?.email.trim().toLowerCase() ?? "";
  if (!uuid.test(id)) return missing(c);
  if (!isEmail(email) || email.length > 254) return invalid(c, "Enter a valid employee email.");
  const deps = c.env.deps, user = c.get("userId");
  if (await throttled(c, `business:invite:owner:${user}`, 40, 3600) ||
      await throttled(c, `business:invite:send:${user}:${id}:${email}`, 1, 30)) return tooMany(c);
  if (deps.mailer === noMailer) return fail(c, 503, "mail_unavailable", "Email delivery is unavailable.");
  try {
    const result = await invites.issue(deps, user, id, email);
    if (result === "forbidden") return forbidden(c);
    if (result === "member") return fail(c, 409, "already_member", "That account is already in this company.");
    return result === "sent" ? c.body(null, 204) : missing(c);
  } catch {
    return fail(c, 503, "mail_unavailable", "Could not send the employee invitation. Try again.");
  }
}

export async function pendingInvite(c: Ctx) {
  const id = param(c, "company");
  if (!uuid.test(id)) return missing(c);
  const pending = await invites.pending(c.env.deps, c.get("userId"), id);
  return pending ? c.json(pending) : missing(c);
}

export async function acceptInvite(c: Ctx) {
  const id = param(c, "company");
  const code = (await readBody(c, { code: "string" }))?.code.trim() ?? "";
  if (!uuid.test(id) || !/^\d{8}$/.test(code)) return invalid(c, "Enter the eight-digit invitation code.");
  const user = c.get("userId");
  if (await throttled(c, `business:invite:accept:${user}:${id}`, 8, 900)) return tooMany(c);
  return await invites.accept(c.env.deps, user, id, code)
    ? c.body(null, 204)
    : fail(c, 400, "invalid_invite", "The invitation code is invalid or expired. Use the invited Envi account.");
}

export async function cancelInvite(c: Ctx) {
  const id = param(c, "invite");
  if (!uuid.test(id)) return missing(c);
  return companyRoute(c, async (tx, company, user) => {
    const removed = await tx.one<{ email: string }>(
      "DELETE FROM vault_business_invitations WHERE company_id = $1 AND id = $2 RETURNING email", [company.id, id],
    );
    if (!removed) return missing(c);
    await recordBusinessActivity(tx, company.id, user, { action: "invite_canceled", contact: removed.email });
    return c.body(null, 204);
  }, true);
}

export async function removePerson(c: Ctx) {
  const id = param(c, "person");
  if (!uuid.test(id)) return missing(c);
  return companyRoute(c, async (tx, company, user) => {
    const removed = await tx.exec("DELETE FROM vault_business_people WHERE company_id = $1 AND user_id = $2", [company.id, id]);
    if (!removed) return missing(c);
    await recordBusinessActivity(tx, company.id, user, { action: "offboarded", person: id });
    return c.body(null, 204);
  }, true);
}

export async function addGroup(c: Ctx) {
  const name = await nameFrom(c);
  if (!name) return invalid(c, "Enter a group name up to 80 characters.");
  return companyRoute(c, async (tx, company, user) => {
    const group = (await tx.one<{ id: string; name: string }>(
      "INSERT INTO vault_business_groups (company_id, name) VALUES ($1,$2) RETURNING id, name", [company.id, name],
    ))!;
    await recordBusinessActivity(tx, company.id, user, { action: "group_created", group: group.id });
    return c.json(group, 201);
  }, true);
}

export async function groupPerson(c: Ctx) {
  const group = param(c, "group"), person = param(c, "person");
  if (!uuid.test(group) || !uuid.test(person)) return missing(c);
  return companyRoute(c, async (tx, company, user) => {
    if (c.req.method === "DELETE") {
      const removed = await tx.exec(
        "DELETE FROM vault_business_group_people WHERE company_id = $1 AND group_id = $2 AND user_id = $3",
        [company.id, group, person],
      );
      if (!removed) return missing(c);
      await recordBusinessActivity(tx, company.id, user, { action: "group_left", group, person });
      return c.body(null, 204);
    }
    const eligible = await tx.one(
      `SELECT 1 FROM vault_business_groups g JOIN vault_business_people p ON p.company_id = g.company_id
       WHERE g.company_id = $1 AND g.id = $2 AND p.user_id = $3`, [company.id, group, person],
    );
    if (!eligible) return missing(c);
    const added = await tx.exec(
      "INSERT INTO vault_business_group_people (company_id, group_id, user_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING",
      [company.id, group, person],
    );
    if (added) await recordBusinessActivity(tx, company.id, user, { action: "group_joined", group, person });
    return c.body(null, 204);
  }, true);
}

export async function addVault(c: Ctx) {
  const name = await nameFrom(c);
  if (!name) return invalid(c, "Enter a vault name up to 80 characters.");
  return companyRoute(c, async (tx, company) => c.json(await tx.one(
    "INSERT INTO vault_business_vaults (company_id, name) VALUES ($1,$2) RETURNING id, name", [company.id, name],
  ), 201), true);
}

export async function readVault(c: Ctx) {
  return vaultRoute(c, async (tx, _company, vault) => c.json(await business.vaultDetail(tx, vault)));
}

export async function grant(c: Ctx) {
  const body = await readBody(c, { principal: "string", id: "string", permission: "string" });
  if (!body || !uuid.test(body.id) || !["group", "person"].includes(body.principal) ||
      !["view", "edit", "manage"].includes(body.permission)) return invalid(c, "Choose a principal and permission.");
  return vaultRoute(c, async (tx, company, vault, user) => {
    if (!company.owner) return forbidden(c);
    const { principal, id, permission } = body;
    const eligible = principal === "group"
      ? await tx.one("SELECT 1 FROM vault_business_groups WHERE company_id = $1 AND id = $2", [company.id, id])
      : await tx.one("SELECT 1 FROM vault_business_people WHERE company_id = $1 AND user_id = $2", [company.id, id]);
    if (!eligible) return missing(c);
    const group = principal === "group" ? id : null;
    const person = principal === "person" ? id : null;
    const added = await tx.exec(
      `INSERT INTO vault_business_grants (company_id, vault_id, group_id, user_id, permission)
       VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
      [company.id, vault.id, group, person, permission],
    );
    if (added) await recordBusinessActivity(tx, company.id, user, {
      action: "access_granted", vault: vault.id, group, person, permission: permission as business.Permission,
    });
    return c.body(null, 204);
  });
}

export async function revoke(c: Ctx) {
  const id = param(c, "grant");
  if (!uuid.test(id)) return missing(c);
  return vaultRoute(c, async (tx, company, vault, user) => {
    if (!vault.manage) return forbidden(c);
    const removed = await tx.one<{ group_id: string | null; user_id: string | null; permission: business.Permission }>(
      `DELETE FROM vault_business_grants WHERE id = $1 AND vault_id = $2 AND ($3 OR permission <> 'manage')
       RETURNING group_id, user_id, permission`,
      [id, vault.id, company.owner],
    );
    if (!removed) return missing(c);
    await recordBusinessActivity(tx, company.id, user, {
      action: "access_revoked", vault: vault.id, group: removed.group_id, person: removed.user_id, permission: removed.permission,
    });
    return c.body(null, 204);
  });
}

export async function addItem(c: Ctx) {
  const key = (await readBody(c, { sample_key: "string" }))?.sample_key ?? "";
  if (!business.isSample(key)) return invalid(c, "Choose a fictional sample.");
  return vaultRoute(c, async (tx, _company, vault) => {
    if (!vault.edit) return forbidden(c);
    return c.json(await tx.one(
      `INSERT INTO vault_business_items (vault_id, sample_key) VALUES ($1,$2)
       ON CONFLICT (vault_id, sample_key) DO UPDATE SET sample_key = EXCLUDED.sample_key RETURNING id`,
      [vault.id, key],
    ), 201);
  });
}

export async function item(c: Ctx) {
  const id = param(c, "item");
  if (!uuid.test(id)) return missing(c);
  return vaultRoute(c, async (tx, _company, vault) => {
    if (c.req.method === "DELETE") {
      if (!vault.edit) return forbidden(c);
      return await tx.exec("DELETE FROM vault_business_items WHERE vault_id = $1 AND id = $2", [vault.id, id])
        ? c.body(null, 204) : missing(c);
    }
    if (!vault.view) return forbidden(c);
    const detail = await business.sampleDetail(tx, vault.id, id);
    return detail ? c.json(detail) : missing(c);
  });
}

export async function reveal(c: Ctx) {
  const id = param(c, "item");
  if (!uuid.test(id)) return missing(c);
  return vaultRoute(c, async (tx, company, vault, user) => {
    if (!vault.view) return forbidden(c);
    const detail = await business.revealSample(tx, vault.id, id);
    if (!detail) return missing(c);
    await recordBusinessActivity(tx, company.id, user, { action: "login_reveal", vault: vault.id, item: id });
    return c.json(detail);
  });
}
