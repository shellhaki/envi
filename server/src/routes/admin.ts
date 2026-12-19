import { Invalid } from "../errors";
import { fail, readBody, param, type Ctx } from "../http";
import * as admin from "../services/admin";
import { sendAnnouncement as send } from "../services/announce";

// Largest expense accepted, in minor units (100_000_000_000 = 1e9 major units). Matches the web form.
const MAX_EXPENSE_MINOR = 100_000_000_000;

// Unexpected errors are logged server-side and answered generically: raw
// Postgres messages (invalid uuids, date ranges, ...) must not reach clients.
function internalError(c: Ctx, code: string, err: unknown) {
  console.error(err);
  return fail(c, 500, code, "internal error");
}

function invalidOrInternal(c: Ctx, code: string, err: unknown) {
  if (err instanceof Invalid) return fail(c, 400, code, err.message);
  return internalError(c, code, err);
}

// GET /admin/whoami tells the dashboard whether to show the admin link.
export function whoami(c: Ctx) {
  const role = c.get("operatorRole");
  return c.json({
    operator: true,
    role,
    email: c.get("operatorEmail"),
    announce: admin.mayAnnounce(role),
    manage: admin.mayManage(role),
  });
}

// GET /admin/stats
export async function stats(c: Ctx) {
  const { db, config } = c.env.deps;
  try {
    return c.json(await admin.snapshot(db, config.mode, config.currency));
  } catch (err) {
    return internalError(c, "admin_stats_failed", err);
  }
}

// POST /admin/expenses {amount_minor, currency, category, description, spent_on, recurring}
export async function addExpense(c: Ctx) {
  const body = await readBody(c, {
    amount_minor: "number", currency: "string", category: "string", description: "string", spent_on: "string", recurring: "string",
  });
  if (!body) return fail(c, 400, "invalid_body", "invalid request body");
  // Minor units are integers: reject anything that is not a safe whole number within a sane cap.
  if (!Number.isSafeInteger(body.amount_minor) || body.amount_minor <= 0 || body.amount_minor > MAX_EXPENSE_MINOR) {
    return fail(c, 400, "invalid_expense", "amount must be a positive whole number of minor units");
  }
  if (body.spent_on && !isDate(body.spent_on)) return fail(c, 400, "invalid_date", "spent_on must be YYYY-MM-DD");
  try {
    return c.json(await admin.addExpense(c.env.deps.db, c.get("userId"), body), 201);
  } catch (err) {
    return invalidOrInternal(c, "invalid_expense", err);
  }
}

// DELETE /admin/expenses/:id
export async function deleteExpense(c: Ctx) {
  try {
    await admin.deleteExpense(c.env.deps.db, param(c, "id"));
  } catch (err) {
    return internalError(c, "delete_failed", err);
  }
  return c.body(null, 204);
}

// GET /admin/operators
export async function listOperators(c: Ctx) {
  const { db, config } = c.env.deps;
  try {
    return c.json({ operators: await admin.listOperators(db, config.admins) });
  } catch (err) {
    return internalError(c, "operators_failed", err);
  }
}

// POST /admin/operators {email, name, role}
export async function addOperator(c: Ctx) {
  const body = await readBody(c, { email: "string", name: "string", role: "string" });
  if (!body) return fail(c, 400, "invalid_body", "invalid request body");
  try {
    return c.json(await admin.addOperator(c.env.deps.db, c.get("userId"), body.email, body.name, body.role), 201);
  } catch (err) {
    return invalidOrInternal(c, "invalid_operator", err);
  }
}

// DELETE /admin/operators/:id
export async function removeOperator(c: Ctx) {
  const { db, config } = c.env.deps;
  // Normalise once: Postgres accepts uppercase UUIDs, so a case-sensitive
  // comparison would let an uppercase id slip past the self/last-admin guard.
  const id = param(c, "id").trim().toLowerCase();
  try {
    const outcome = await admin.removeOperator(db, id, c.get("operatorEmail") ?? "", config.admins);
    if (outcome === "self") return fail(c, 403, "cannot_remove_self", "you cannot remove yourself");
    if (outcome === "last_admin") return fail(c, 403, "last_admin", "the last admin cannot be removed");
  } catch (err) {
    return internalError(c, "delete_failed", err);
  }
  return c.body(null, 204);
}

// GET /admin/announcements
export async function listAnnouncements(c: Ctx) {
  const { db } = c.env.deps;
  try {
    return c.json({ announcements: await admin.listAnnouncements(db, 25), recipients: await admin.recipientCount(db) });
  } catch (err) {
    return internalError(c, "announcements_failed", err);
  }
}

// POST /admin/announcements {subject, body, confirm: true, idempotency_key} emails every subscribed user.
// A repeated idempotency_key returns the original announcement without emailing again.
export async function sendAnnouncement(c: Ctx) {
  const body = await readBody(c, { subject: "string", body: "string", confirm: "boolean", idempotency_key: "string" });
  if (!body) return fail(c, 400, "invalid_body", "invalid request body");
  if (!body.confirm) return fail(c, 400, "not_confirmed", "sending to everyone has to be confirmed");
  try {
    const sent = await send(c.env.deps, c.get("userId"), c.get("operatorEmail"), body.subject, body.body, body.idempotency_key || undefined);
    return c.json(sent, 201);
  } catch (err) {
    return invalidOrInternal(c, "announce_failed", err);
  }
}

function isDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  // Round-trip through UTC so impossible dates (2026-02-31) that Date.parse
  // would roll over to March are rejected instead of failing in Postgres.
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
