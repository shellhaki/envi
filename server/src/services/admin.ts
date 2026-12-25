// Instance-wide figures and tools for the operator screen: users, usage, revenue, costs, operators.

import type { Db } from "../db";
import { Invalid } from "../errors";
import { isEmail } from "../http";
import { TEAM_PRICE_MINOR } from "./billing";

export const ROLE_ADMIN = "admin";
export const ROLE_ANNOUNCER = "announcer";

export const mayAnnounce = (role: string) => role === ROLE_ADMIN || role === ROLE_ANNOUNCER;
export const mayManage = (role: string) => role === ROLE_ADMIN;

// Dates are returned in the format the retired Go server used, which the dashboard still reads: "2026-11-12T00:00:00Z".
const asTime = (column: string) => `to_char(${column}, 'YYYY-MM-DD"T00:00:00Z"')`;

// snapshot is everything the admin screen shows, in one round trip. The
// sections are independent, so they run concurrently instead of one after
// another; the signups counts are grouped aggregates over just the 50
// returned users rather than two correlated subqueries per row.
export async function snapshot(db: Db, mode: string, currency: string) {
  const [totals_, last_7_days, last_30_days, revenue_, spending_, signups, growth] = await Promise.all([
    totals(db),
    recent(db, 7),
    recent(db, 30),
    revenue(db),
    spending(db, 25),
    db.query(
      `WITH recent_users AS (
         SELECT u.id, u.email, coalesce(u.name, '') AS name, u.created_at
           FROM users u
          ORDER BY u.created_at DESC
          LIMIT 50
       ),
       project_counts AS (
         SELECT m.user_id, count(*) AS n
           FROM projects p
           JOIN memberships m ON m.org_id = p.org_id
          WHERE m.user_id IN (SELECT id FROM recent_users)
          GROUP BY m.user_id
       ),
       secret_counts AS (
         SELECT m.user_id, count(*) AS n
           FROM secrets s
           JOIN environments e ON e.id = s.environment_id
           JOIN projects p ON p.id = e.project_id
           JOIN memberships m ON m.org_id = p.org_id
          WHERE m.user_id IN (SELECT id FROM recent_users) AND s.deleted_at IS NULL
          GROUP BY m.user_id
       )
       SELECT r.email, r.name, r.created_at,
              coalesce(p.n, 0) AS projects,
              coalesce(s.n, 0) AS secrets
         FROM recent_users r
         LEFT JOIN project_counts p ON p.user_id = r.id
         LEFT JOIN secret_counts s ON s.user_id = r.id
        ORDER BY r.created_at DESC`,
    ),
    // One row per day, including days with no sign-ups.
    db.query(
      `SELECT ${asTime("d")} AS day, coalesce(c.n, 0) AS users
         FROM generate_series(current_date - 29, current_date, '1 day') AS d
         LEFT JOIN (
           SELECT created_at::date AS day, count(*) AS n FROM users
            WHERE created_at >= current_date - 29 GROUP BY 1
         ) c ON c.day = d::date
        ORDER BY d`,
    ),
  ]);
  return {
    generated_at: new Date(),
    mode,
    currency,
    totals: totals_,
    last_7_days,
    last_30_days,
    revenue: revenue_,
    spending: spending_,
    signups,
    growth,
  };
}

// counts is what the separate Envi admin page may know: how many, never whose.
export function counts(db: Db) {
  return db.one(
    `SELECT (SELECT count(*) FROM users) AS people, (SELECT count(*) FROM projects) AS projects,
            (SELECT count(*) FROM secrets WHERE deleted_at IS NULL) AS secrets`,
  );
}

async function totals(db: Db) {
  return db.one(
    `SELECT
       (SELECT count(*) FROM users) AS users,
       (SELECT count(*) FROM organizations) AS organizations,
       (SELECT count(*) FROM organizations WHERE type = 'team') AS team_orgs,
       (SELECT count(*) FROM projects) AS projects,
       (SELECT count(*) FROM environments) AS environments,
       (SELECT count(*) FROM environments WHERE is_production) AS production_envs,
       (SELECT count(*) FROM secrets WHERE deleted_at IS NULL) AS secrets,
       (SELECT count(*) FROM secret_versions) AS secret_versions,
       (SELECT count(*) FROM kv_entries) AS kv_entries,
       (SELECT count(*) FROM access_grants) AS grants,
       (SELECT count(*) FROM invitations WHERE status = 'pending') AS pending_invites,
       (SELECT count(*) FROM service_identities) AS service_tokens,
       (SELECT count(*) FROM api_tokens WHERE user_id IS NOT NULL AND revoked_at IS NULL) AS api_keys`,
  );
}

async function recent(db: Db, days: number) {
  return db.one(
    `SELECT
       (SELECT count(*) FROM users WHERE created_at >= $1) AS new_users,
       (SELECT count(*) FROM projects WHERE created_at >= $1) AS new_projects,
       (SELECT count(*) FROM audit_events WHERE created_at >= $1 AND action IN ('secret.write', 'secret.delete')) AS secret_writes,
       (SELECT count(*) FROM audit_events WHERE created_at >= $1 AND action = 'secret.read') AS secret_reads,
       (SELECT count(DISTINCT org_id) FROM audit_events WHERE created_at >= $1) AS active_orgs,
       (SELECT count(DISTINCT actor_id) FROM audit_events WHERE created_at >= $1 AND actor_id IS NOT NULL) AS active_people`,
    [new Date(Date.now() - days * 24 * 60 * 60 * 1000)],
  );
}

// revenue: Team counts as MRR; pay as you go counts the money actually collected, per currency.
async function revenue(db: Db) {
  const countsPromise = db.one(
    `SELECT
       (SELECT count(*) FROM billing_accounts WHERE plan = 'team') AS team_orgs,
       (SELECT count(*) FROM billing_accounts WHERE plan = 'payg') AS payg_orgs,
       (SELECT count(*) FROM billing_accounts WHERE subscription_status = 'trialing') AS trial_orgs,
       (SELECT count(*) FROM organizations) AS orgs,
       (SELECT count(*) FROM payg_charges WHERE status = 'failed') AS failed_charges`,
  );
  const collectedPromise = db.query(
    `SELECT currency,
              coalesce(sum(amount_minor + carried_minor) FILTER (WHERE updated_at >= date_trunc('month', now())), 0) AS this_month_minor,
              coalesce(sum(amount_minor + carried_minor), 0) AS all_time_minor
         FROM payg_charges
        WHERE status = 'succeeded'
        GROUP BY currency
        ORDER BY currency`,
  );
  const counts = await countsPromise;
  const paid = counts!.team_orgs + counts!.payg_orgs;
  return {
    available: true,
    // MRR is USD-denominated: Team orgs at the USD price (NGN orgs convert separately).
    mrr: (counts!.team_orgs * TEAM_PRICE_MINOR.USD) / 100,
    paid_orgs: paid,
    free_orgs: counts!.orgs - paid,
    trial_orgs: counts!.trial_orgs,
    team_orgs: counts!.team_orgs,
    payg_orgs: counts!.payg_orgs,
    collected: await collectedPromise,
    failed_charges: counts!.failed_charges,
  };
}

// --- expenses ------------------------------------------------------------------

export type ExpenseInput = {
  amount_minor: number;
  currency: string;
  category: string;
  description: string;
  spent_on: string; // YYYY-MM-DD, or "" for today
  recurring: string;
};

const expenseColumns = `id, amount_minor, currency, category, description, ${asTime("spent_on")} AS spent_on, recurring, created_at`;

export async function addExpense(db: Db, operatorId: string, input: ExpenseInput) {
  if (!(input.amount_minor > 0)) throw new Invalid("amount must be greater than zero");
  const currency = input.currency.trim().toUpperCase();
  if (currency !== "NGN" && currency !== "USD") throw new Invalid("currency must be NGN or USD");
  const category = input.category.trim();
  if (!category) throw new Invalid("category is required");
  const recurring = input.recurring || "once";
  if (!["once", "monthly", "yearly"].includes(recurring)) throw new Invalid("recurring must be once, monthly or yearly");

  return db.one(
    `INSERT INTO expenses (amount_minor, currency, category, description, spent_on, recurring, created_by)
     VALUES ($1, $2, $3, $4, COALESCE($5::date, current_date), $6, $7)
     RETURNING ${expenseColumns}`,
    [input.amount_minor, currency, category, input.description.trim(), input.spent_on || null, recurring, operatorId],
  );
}

export async function deleteExpense(db: Db, id: string) {
  await db.exec(`DELETE FROM expenses WHERE id = $1`, [id]);
}

async function spending(db: Db, limit: number) {
  const [totals, categories, recent] = await Promise.all([
    // monthly_minor counts monthly items as they are and yearly ones divided by twelve.
    db.query(
      `SELECT currency, sum(amount_minor) AS total_minor,
              sum(CASE recurring WHEN 'monthly' THEN amount_minor WHEN 'yearly' THEN amount_minor / 12 ELSE 0 END) AS monthly_minor,
              count(*) AS count
         FROM expenses GROUP BY currency ORDER BY currency`,
    ),
    db.query(
      `SELECT category, currency, sum(amount_minor) AS total_minor, count(*) AS count
         FROM expenses GROUP BY category, currency ORDER BY sum(amount_minor) DESC LIMIT 12`,
    ),
    db.query(`SELECT ${expenseColumns} FROM expenses ORDER BY spent_on DESC, created_at DESC LIMIT $1`, [limit]),
  ]);
  return { totals, categories, recent };
}

// --- operators -------------------------------------------------------------------

// roleFor resolves somebody's role: ENVI_ADMINS first, then the operators table.
export async function roleFor(db: Db, email: string, envAdmins: string[]): Promise<string> {
  const normalised = email.trim().toLowerCase();
  if (!normalised) return "";
  if (envAdmins.includes(normalised)) return ROLE_ADMIN;
  const row = await db.one(`SELECT role FROM operators WHERE email = $1`, [normalised]).catch(() => undefined);
  return row?.role ?? "";
}

// listOperators lists everyone, with the ENVI_ADMINS addresses first and marked.
export async function listOperators(db: Db, envAdmins: string[]) {
  const fromEnv = envAdmins.map((email) => ({
    id: "", email, name: "Deploy admin", role: ROLE_ADMIN, from_env: true, created_at: "0001-01-01T00:00:00Z",
  }));
  const rows = await db.query(`SELECT id, email, name, role, false AS from_env, created_at FROM operators ORDER BY role, created_at`);
  return [...fromEnv, ...rows.filter((o) => !envAdmins.includes(o.email))];
}

const MAX_OPERATOR_EMAIL_LENGTH = 254;
const MAX_OPERATOR_NAME_LENGTH = 100;

export async function addOperator(db: Db, actorId: string, rawEmail: string, rawName: string, role: string) {
  const email = rawEmail.trim().toLowerCase();
  if (email.length > MAX_OPERATOR_EMAIL_LENGTH) throw new Invalid("email is too long");
  if (!isEmail(email)) throw new Invalid("a valid email address is required");
  const name = rawName.trim();
  if (!name) throw new Invalid("name is required");
  if (name.length > MAX_OPERATOR_NAME_LENGTH) throw new Invalid("name is too long");
  if (role !== ROLE_ADMIN && role !== ROLE_ANNOUNCER) throw new Invalid("role must be admin or announcer");
  return db.one(
    `INSERT INTO operators (email, name, role, created_by) VALUES ($1, $2, $3, $4)
         ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, role = EXCLUDED.role
     RETURNING id, email, name, role, false AS from_env, created_at`,
    [email, name, role, actorId || null],
  );
}

// removeOperator deletes an operator only if it is neither the caller nor
// the last admin. The re-read, both checks and the delete run in one
// transaction under an advisory lock, so two concurrent deletions of the
// last two admins cannot both pass the check and leave none. Ids compare
// case-insensitively: Postgres accepts uppercase UUIDs. Returns the outcome
// so the route can answer; an unknown id is "not_found" (the route's 204).
export async function removeOperator(db: Db, id: string, selfEmail: string, envAdmins: string[]) {
  const targetId = id.trim().toLowerCase();
  const self = selfEmail.trim().toLowerCase();
  const env = envAdmins.map((e) => e.trim().toLowerCase()).filter(Boolean);
  return db.transaction(async (tx) => {
    await tx.query(`SELECT pg_advisory_xact_lock(hashtext('envi:operators'))`);
    const rows = await tx.query(`SELECT id, email, role FROM operators`);
    const target = rows.find((o) => String(o.id).toLowerCase() === targetId);
    if (!target) return "not_found" as const;
    if (self && String(target.email).trim().toLowerCase() === self) return "self" as const;
    const dbAdmins = rows.filter(
      (o) => o.role === ROLE_ADMIN && !env.includes(String(o.email).trim().toLowerCase()),
    ).length;
    if (target.role === ROLE_ADMIN && env.length + dbAdmins <= 1) return "last_admin" as const;
    await tx.exec(`DELETE FROM operators WHERE id = $1`, [target.id]);
    return "removed" as const;
  });
}

// --- announcements -------------------------------------------------------------------

const announcementColumns = `id, subject, body, sent_by_email, recipients, failures, created_at`;

export async function recipients(db: Db): Promise<string[]> {
  const rows = await db.query(
    `SELECT DISTINCT u.email FROM users u
       JOIN memberships m ON m.user_id = u.id
       JOIN organizations o ON o.id = m.org_id
      WHERE o.is_subscribed
      ORDER BY u.email`,
  );
  return rows.map((r) => r.email);
}

export async function recipientCount(db: Db): Promise<number> {
  const row = await db.one(
    `SELECT count(DISTINCT u.email) AS n FROM users u
       JOIN memberships m ON m.user_id = u.id
       JOIN organizations o ON o.id = m.org_id
      WHERE o.is_subscribed`,
  );
  return row!.n;
}

export async function recordAnnouncement(db: Db, actorId: string, actorEmail: string, rawSubject: string, rawBody: string, count: number) {
  const subject = rawSubject.trim();
  if (!subject) throw new Invalid("subject is required");
  const body = rawBody.trim();
  if (!body) throw new Invalid("body is required");
  // failures starts one past recipients: the pending marker announce.ts
  // reads as "not delivered yet". noteFailures overwrites it with the real
  // count (never above recipients) once delivery finishes, which is also
  // its completion mark. It is clamped back to 0 here so callers never see it.
  const row = await db.one(
    `INSERT INTO announcements (subject, body, sent_by, sent_by_email, recipients, failures)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${announcementColumns}`,
    [subject, body, actorId || null, actorEmail, count, count + 1],
  );
  return row && row.failures > row.recipients ? { ...row, failures: 0 } : row;
}

export async function noteFailures(db: Db, id: string, failures: number, recipients?: number) {
  if (recipients === undefined) {
    await db.exec(`UPDATE announcements SET failures = $2 WHERE id = $1`, [id, failures]);
  } else {
    await db.exec(`UPDATE announcements SET failures = $2, recipients = $3 WHERE id = $1`, [id, failures, recipients]);
  }
}

export async function listAnnouncements(db: Db, limit: number) {
  const rows = await db.query(`SELECT ${announcementColumns} FROM announcements ORDER BY created_at DESC LIMIT $1`, [limit]);
  // Clamp the pending marker (see recordAnnouncement) so the screen shows 0 failures, as before.
  return rows.map((r) => (r.failures > r.recipients ? { ...r, failures: 0 } : r));
}
