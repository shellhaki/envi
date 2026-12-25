// Billing decides what an organization owes and whether it may add another person or agent.
// Paystack moves the money; everything about what is owed is decided here, against Envi's own database.

import type { Deps } from "../deps";
import type { Queryable } from "../db";
import { paystackInvoiceClient } from "./paystack";

export const PER_MEMBER: Record<string, number> = { USD: 40, NGN: 60000 }; // $0.40, ₦600 per extra person per month
export const MINIMUM: Record<string, number> = { USD: 300, NGN: 0 }; // smallest monthly charge worth making
export const TEAM_PRICE_MINOR: Record<string, number> = { USD: 400, NGN: 10000 }; // $4.00; ₦100.00 TEST price for Paystack testing — restore NGN to 400000 (₦4,000.00) after
export const MAX_ATTEMPTS = 3; // at once, after 3 days, after 7
export const FREE_AGENT_LIMIT = 3; // agents included on the free plan

// Refusal is why an organization may not add somebody or an agent; the API answers it with 402.
export class Refusal extends Error {
  constructor(public code: string, public plan: string, message: string) {
    super(message);
  }
  toJSON() {
    return { code: this.code, error: this.message, plan: this.plan };
  }
}

export class BillingError extends Error {}

export type Account = {
  org_id: string;
  plan: string;
  currency: string;
  card_saved: boolean;
  card_brand: string;
  card_last4: string;
  subscription_status: string;
  cancel_at_period_end: boolean;
  current_period_end: Date | null;
  trial_ends_at: Date | null;
  trial_used: boolean;
  payg_cap: number;
};

type AccountRow = Account & { customerEmail: string; authorizationCode: string; subscriptionId: string };

// collaboratorsSql selects the extra people in org $1: grant holders on its projects who aren't members.
export const collaboratorsSql = `
  SELECT DISTINCT g.subject_user_id
    FROM access_grants g
    JOIN projects p ON p.id = g.project_id
   WHERE p.org_id = $1
     AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.org_id = $1 AND m.user_id = g.subject_user_id)`;

// monthOf is the first day of the date's month, as stored: "2026-11-01".
export function monthOf(date: Date): string {
  return date.toISOString().slice(0, 8) + "01";
}

// loadAccount reads an organization's billing state. No row means free.
export async function loadAccount(db: Queryable, orgId: string): Promise<AccountRow> {
  const row = await db.one(
    `SELECT plan, currency, paystack_customer_email, paystack_authorization_code, card_saved, card_brand, card_last4, subscription_id,
            subscription_status, cancel_at_period_end, current_period_end, trial_ends_at, trial_used, payg_cap
       FROM billing_accounts WHERE org_id = $1`,
    [orgId],
  );
  return {
    org_id: orgId,
    plan: row?.plan ?? "free",
    currency: row?.currency ?? "USD",
    card_saved: row?.card_saved ?? false,
    card_brand: row?.card_brand ?? "",
    card_last4: row?.card_last4 ?? "",
    subscription_status: row?.subscription_status ?? "",
    cancel_at_period_end: row?.cancel_at_period_end ?? false,
    current_period_end: row?.current_period_end ?? null,
    trial_ends_at: row?.trial_ends_at ?? null,
    trial_used: row?.trial_used ?? false,
    payg_cap: row?.payg_cap ?? 20,
    customerEmail: row?.paystack_customer_email ?? "",
    authorizationCode: row?.paystack_authorization_code ?? "",
    subscriptionId: row?.subscription_id ?? "",
  };
}

function endDate(value: Date | string | null): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

// teamActive: on Team and paid for (past_due is still being retried, so it counts).
// A period that has already ended is not active: requiring the relevant end
// date (when one is set) to still be in the future stops an expired Team
// organization that never paid from adding people indefinitely.
function teamActive(a: Account, now: Date) {
  if (a.plan !== "team" || !["active", "trialing", "past_due"].includes(a.subscription_status)) return false;
  const end = endDate(a.subscription_status === "trialing" ? a.trial_ends_at : a.current_period_end);
  return !end || end.getTime() > now.getTime();
}

function publicAccount({ customerEmail, authorizationCode, subscriptionId, ...account }: AccountRow): Account {
  return account;
}

async function pastDue(db: Queryable, orgId: string): Promise<boolean> {
  const row = await db.one(
    `SELECT EXISTS (SELECT 1 FROM payg_charges WHERE org_id = $1 AND status = 'failed' AND attempts >= $2) AS due`,
    [orgId, MAX_ATTEMPTS],
  );
  return row!.due;
}

// allowNewPerson throws a Refusal if orgId may not give email access.
// Callers granting access inside a transaction pass that transaction (as the
// fourth argument, or an options object carrying it) so the payg cap check
// locks the billing row and holds the lock until the grant commits there.
export async function allowNewPerson(
  deps: Deps,
  orgId: string,
  email: string,
  tx?: Queryable | { tx?: Queryable; db?: Queryable },
): Promise<void> {
  if (!deps.paystack) return;
  const db: Queryable =
    !tx ? deps.db : "query" in tx ? tx : (tx.tx ?? tx.db ?? deps.db);
  // Lock only on a caller-supplied transaction handle: an explicit tx, or a
  // db that is itself a transaction (no transaction method of its own). The
  // top-level pool Db has one, and locking through it while a caller's
  // transaction already holds the row would deadlock.
  const lockOnDb = Boolean(tx) || typeof (db as Partial<import("../db").Db>).transaction !== "function";
  const alreadyIn = await db.one(
    `SELECT EXISTS (
       SELECT 1 FROM users u
        WHERE lower(u.email) = lower($2)
          AND (u.id IN (${collaboratorsSql})
               OR EXISTS (SELECT 1 FROM memberships m WHERE m.org_id = $1 AND m.user_id = u.id))
     ) AS ok`,
    [orgId, email],
  );
  if (alreadyIn!.ok) return;

  const account = await loadAccount(db, orgId);
  if (teamActive(account, deps.now())) return;
  if (account.plan !== "payg") {
    throw new Refusal("payment_required", "free",
      "the free plan is for one person; choose pay as you go or Team on the billing page to add anyone else");
  }
  if (!account.card_saved) {
    throw new Refusal("payment_required", "payg",
      "pay as you go needs a saved card before anyone can be added; finish setting it up on the billing page");
  }
  if (await pastDue(db, orgId)) {
    throw new Refusal("payg_past_due", "payg",
      "a pay-as-you-go charge has failed; update the card on the billing page before adding anyone else");
  }
  // Lock the org's billing row before counting, on the caller's transaction
  // when one was passed: a concurrent grant for the same org waits here
  // until the first commits, then counts it, so two accepts at cap-1 cannot
  // both pass, and the lock is held until that grant itself commits. With
  // no transaction passed, locking on the pool would release with the
  // statement anyway (and could deadlock against a caller transaction that
  // already holds the row lock), so the plain count read is kept.
  if (lockOnDb) {
    await db.query(
      `SELECT org_id FROM billing_accounts WHERE org_id = $1 FOR UPDATE`,
      [orgId],
    );
  }
  const extras = await db.one(`SELECT count(*) AS n FROM (${collaboratorsSql}) c`, [orgId]);
  if (extras!.n >= account.payg_cap) {
    throw new Refusal("payg_cap_reached", "payg", `pay as you go is capped at ${account.payg_cap} extra people; Team has no cap`);
  }
}

// agentLimit is how many agents orgId may hold, or null for unlimited:
// billing off (self-hosted), Team in good standing, and pay as you go with a
// saved card are unlimited; everyone else gets the free plan's agents.
export async function agentLimit(deps: Deps, orgId: string, db: Queryable = deps.db): Promise<number | null> {
  if (!deps.paystack) return null;
  const account = await loadAccount(db, orgId);
  if (teamActive(account, deps.now())) return null;
  if (account.plan === "payg" && account.card_saved) return null;
  return FREE_AGENT_LIMIT;
}

// allowNewAgent throws a Refusal if orgId may not create another agent. It
// counts non-revoked agents, so revoking or deleting frees a slot, while a
// suspended or expired agent still counts: it can be resumed or extended.
// Existing agents over the limit are untouched; only creation is refused.
// Callers pass their transaction so the lock below is held until the new
// agent commits there.
export async function allowNewAgent(deps: Deps, orgId: string, tx: Queryable): Promise<void> {
  if (!deps.paystack) return;
  // Lock the organization row before counting, on the caller's transaction:
  // a concurrent create for the same org waits here until the first commits,
  // then counts it, so two creates at limit-1 cannot both pass. The billing
  // row cannot be the lock: a free org may not have one yet.
  await tx.query(`SELECT id FROM organizations WHERE id = $1 FOR UPDATE`, [orgId]);
  const account = await loadAccount(tx, orgId);
  if (teamActive(account, deps.now())) return;
  if (account.plan === "payg" && account.card_saved) return;
  const held = await tx.one(
    `SELECT count(*)::int AS n FROM agents WHERE org_id = $1 AND state <> 'revoked'`,
    [orgId],
  );
  if (held!.n < FREE_AGENT_LIMIT) return;
  if (account.plan === "payg") {
    throw new Refusal("payment_required", "payg",
      "pay as you go needs a saved card for unlimited agents; finish setting it up on the billing page, or upgrade to Team");
  }
  throw new Refusal("payment_required", account.plan,
    `the free plan includes ${FREE_AGENT_LIMIT} agents; upgrade to Team for unlimited agents`);
}

// recordPerson notes that userId counts for orgId this month.
export async function recordPerson(deps: Deps, orgId: string, userId: string): Promise<void> {
  if (!deps.paystack) return;
  await deps.db.exec(
    `INSERT INTO billable_members (org_id, user_id, month)
     SELECT $1, $2, $3 WHERE EXISTS (SELECT 1 FROM billing_accounts WHERE org_id = $1 AND plan = 'payg')
     ON CONFLICT DO NOTHING`,
    [orgId, userId, monthOf(deps.now())],
  );
}

// overview is the billing state the dashboard reads: whether billing is
// enabled on this instance, and the organization's account. Payment history
// and prices are not part of it while payments are being rebuilt.
export async function overview(deps: Deps, orgId: string) {
  const account = await loadAccount(deps.db, orgId);
  return {
    enabled: deps.paystack !== null,
    account: publicAccount(account),
  };
}

// billingPass is the hourly hook the server and worker scheduling call: it
// generates any due Team invoices. The self-hosted server only ever calls
// this hook, so it must run the pass itself (mirroring worker.ts) rather
// than relying on a separate cron entry. generateDueInvoices is imported
// lazily to avoid a static cycle (invoices imports loadAccount from here).
export async function billingPass(deps: Deps): Promise<void> {
  if (!deps.paystack) return;
  const { endFinishedPlans } = await import("./coupons");
  await endFinishedPlans(deps);
  const { generateDueInvoices } = await import("./invoices");
  const base = (deps.config.paystack.returnUrl || deps.config.webUrl).replace(/\/+$/, "");
  const urls = { success: `${base}/dashboard/billing`, cancel: `${base}/dashboard/billing?checkout=cancelled` };
  await generateDueInvoices({
    db: deps.db,
    now: () => deps.now(),
    paystack: paystackInvoiceClient(deps.paystack, urls),
  });
}
