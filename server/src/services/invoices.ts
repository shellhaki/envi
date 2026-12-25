// Monthly Team invoices: one per organization per period, owned by Envi.
// Paystack is only the payment rail: POST /transaction/charge_authorization
// collects a saved authorization and POST /transaction/initialize is the
// hosted "pay this invoice" page. A charge.success webhook (reference
// "invoice-<id>") settles the invoice and renews Team. Amounts are integer
// minor units everywhere here, which is also what Paystack wants.

import type { Db, Queryable } from "../db";
import { isUniqueViolation } from "../db";
import { BillingError, loadAccount, TEAM_PRICE_MINOR } from "./billing";

export type InvoiceStatus = "open" | "paid" | "failed" | "void";

export type Invoice = {
  id: string;
  org_id: string;
  number: string;
  currency: string;
  amount_minor: number;
  status: InvoiceStatus;
  hosted_url: string | null;
  period_start: Date;
  period_end: Date;
  due_at: Date | null;
  paid_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

export type CreateHostedCheckoutInput = {
  email: string;
  amountMinor: number;
  currency: string;
  reference: string;
  metadata: Record<string, string>;
};

export type ChargeResult = { id: string; status: string };

export type HostedCheckoutResult = { checkout_url: string; checkout_id?: string; hosted_url?: string };

// PaystackInvoiceClient is the part of the Paystack rails invoice collection
// uses: a saved-authorization charge, or a hosted checkout as fallback. The
// real implementation is paystackInvoiceClient in ./paystack; tests supply
// a fake. Paystack needs no customer pre-created and has no save-card-only
// flow, so there is no ensureCustomer/saveCardCheckout here.
export interface PaystackInvoiceClient {
  tryCharge(email: string, authorizationCode: string, amountMinor: number, currency: string, reference: string): Promise<ChargeResult>;
  createHostedCheckout(input: CreateHostedCheckoutInput): Promise<HostedCheckoutResult>;
}

export type InvoiceDeps = {
  db: Queryable;
  now: () => Date;
  paystack: PaystackInvoiceClient;
};

// succeededChargeStatus is the explicit succeeded family for a Paystack
// charge reply. Anything else (processing, pending, failed) is not paid
// yet: the invoice stays open and the charge.success webhook settles it.
const SUCCEEDED_STATUSES = new Set(["succeeded", "success", "paid", "completed", "complete"]);

export function succeededChargeStatus(status: string | null | undefined): boolean {
  return !!status && SUCCEEDED_STATUSES.has(status.trim().toLowerCase());
}

// FAILED_CHARGE_STATUSES are the explicit terminal-failure statuses for a
// Paystack charge reply. Anything else that is not a succeeded status
// (processing, pending, unknown/empty) is NOT terminal: the charge may
// still settle, so no hosted checkout may be minted for that invoice.
const FAILED_CHARGE_STATUSES = new Set([
  "failed", "failure", "declined", "card_declined", "refused", "rejected",
  "error", "cancelled", "canceled", "unsuccessful", "payment_failed",
  "charge_failed", "insufficient_funds", "expired_card",
]);

export function failedChargeStatus(status: string | null | undefined): boolean {
  if (!status) return false;
  return FAILED_CHARGE_STATUSES.has(status.trim().toLowerCase().replace(/[\s-]+/g, "_"));
}

// isTerminalChargeError reports whether a thrown charge error is an explicit
// terminal decline: a Paystack 4xx refusal (other than the retryable
// 408/409/429), or a plain decline message from a client. Ambiguous
// transport failures (timeout, network, fetch/socket errors, 5xx) are not
// terminal: Paystack may have processed the charge, so falling through to a
// hosted checkout could charge the customer twice.
export function isTerminalChargeError(err: unknown): boolean {
  const status = (err as { status?: unknown } | null)?.status;
  if (typeof status === "number") {
    if (status >= 400 && status < 500) return status !== 408 && status !== 409 && status !== 429;
    return false;
  }
  const message = err instanceof Error ? err.message : String(err ?? "");
  if (/\b(timeout|timed out|network|fetch failed|socket|econn|abort|unavailable|temporarily)\b/i.test(message)) return false;
  return /\b(declin\w*|refus\w*|reject\w*|insufficient funds|invalid card|card (?:expired|invalid|declined)|payment failed|charge failed)\b/i.test(message) ||
    /not available/i.test(message);
}

// withTransaction runs work in a transaction when db is a top-level Db.
// A Queryable handed in by a caller already inside a transaction (the
// webhook tx, which exposes no transaction method) is used as-is, so both
// writes stay atomic either way.
async function withTransaction<T>(db: Queryable, work: (tx: Queryable) => Promise<T>): Promise<T> {
  const transaction = (db as Partial<Db>).transaction;
  if (typeof transaction === "function") {
    return (transaction as (work: (tx: Queryable) => Promise<T>) => Promise<T>).call(db, work);
  }
  return work(db);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// invoiceIdFromReference reads "invoice-<uuid>" (Paystack references cannot
// contain ":", so the hyphen form is what we mint) or a bare uuid, and
// returns the invoice id, or null when the reference names no invoice.
export function invoiceIdFromReference(reference: string): string | null {
  const id = reference.startsWith("invoice-")
    ? reference.slice("invoice-".length)
    : reference.startsWith("invoice:")
      ? reference.slice("invoice:".length)
      : reference;
  return UUID_RE.test(id) ? id : null;
}

function isoString(value: Date | string | null): string | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toISOString();
}

// The public invoice shape GET /billing and the pay replies return: ISO
// strings, integer minor units, and no internal columns.
export type PublicInvoice = {
  id: string;
  number: string;
  currency: string;
  amount_minor: number;
  status: InvoiceStatus;
  hosted_url: string | null;
  period_start: string;
  period_end: string;
  due_at: string | null;
  paid_at: string | null;
  created_at: string;
};

export function publicInvoice(invoice: Invoice): PublicInvoice {
  return {
    id: invoice.id,
    number: invoice.number,
    currency: invoice.currency,
    amount_minor: Number(invoice.amount_minor),
    status: invoice.status,
    hosted_url: invoice.hosted_url ?? null,
    period_start: isoString(invoice.period_start) ?? "",
    period_end: isoString(invoice.period_end) ?? "",
    due_at: isoString(invoice.due_at),
    paid_at: isoString(invoice.paid_at),
    created_at: isoString(invoice.created_at) ?? "",
  };
}

// addMonths adds calendar months in UTC, clamping the day to the target
// month's last day (Jan 31 + 1 month is Feb 28), as Postgres interval
// arithmetic does.
export function addMonths(date: Date, months: number): Date {
  const result = new Date(date);
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

// invoicePeriod is the month an invoice bills for: the month ending at the
// organization's current period end (or trial end for a legacy trial). This
// mirrors how saved-card conversion charges at period end: the invoice
// collects the finished month, and paying it extends Team by the following
// month (see markInvoicePaidByReference).
function invoicePeriod(
  account: { current_period_end: Date | null; trial_ends_at: Date | null },
  now: Date,
): { start: Date; end: Date } {
  const end = account.current_period_end ?? account.trial_ends_at ?? addMonths(now, 1);
  return { start: addMonths(end, -1), end };
}

const COLUMNS =
  "id, org_id, number, currency, amount_minor, status, hosted_url, " +
  "period_start, period_end, due_at, paid_at, created_at, updated_at";

async function invoiceForPeriod(db: Queryable, orgId: string, periodStart: Date): Promise<Invoice | undefined> {
  return db.one<Invoice>(
    "SELECT " + COLUMNS + " FROM invoices WHERE org_id = $1 AND period_start = $2",
    [orgId, periodStart],
  );
}

async function invoiceById(db: Queryable, invoiceId: string): Promise<Invoice | undefined> {
  return db.one<Invoice>("SELECT " + COLUMNS + " FROM invoices WHERE id = $1", [invoiceId]);
}

// invoiceForOrg reads one of an organization's own invoices. A malformed id
// names no invoice, so it reads as not found rather than a database error.
export async function invoiceForOrg(db: Queryable, orgId: string, invoiceId: string): Promise<Invoice | undefined> {
  if (!UUID_RE.test(invoiceId)) return undefined;
  return db.one<Invoice>(
    "SELECT " + COLUMNS + " FROM invoices WHERE org_id = $1 AND id = $2",
    [orgId, invoiceId],
  );
}

// nextOpenInvoice is the earliest invoice still payable (open or failed).
export async function nextOpenInvoice(db: Queryable, orgId: string): Promise<Invoice | undefined> {
  return db.one<Invoice>(
    "SELECT " + COLUMNS + " FROM invoices WHERE org_id = $1 AND status IN ('open', 'failed')" +
      " ORDER BY period_start ASC, created_at ASC LIMIT 1",
    [orgId],
  );
}

function invoiceNumber(orgId: string, periodStart: Date): string {
  return "INV-" + periodStart.toISOString().slice(0, 10) + "-" + orgId.slice(0, 12);
}

// Prepaid invoices are due at the start of the month they buy. Legacy
// invoices are due at the end and buy the following month. Never extend
// access on replay of the complimentary receipt.
type Settlement = Pick<Invoice, "org_id" | "amount_minor" | "period_start" | "period_end" | "due_at">;

async function extendTeamForPeriod(db: Queryable, invoice: Settlement): Promise<void> {
  if (!invoice.amount_minor) return;
  const prepaid = invoice.due_at?.getTime() === invoice.period_start.getTime();
  const until = prepaid ? invoice.period_end : addMonths(invoice.period_end, 1);
  await db.exec(
    "UPDATE billing_accounts" +
      " SET plan = 'team', subscription_status = 'active', trial_ends_at = NULL, conversion_attempts = 0," +
      " current_period_end = $2, updated_at = now()" +
      " WHERE org_id = $1 AND (current_period_end IS NULL OR current_period_end < $2)",
    [invoice.org_id, until],
  );
}

// settleInvoicePaid transitions the invoice to paid and extends Team. Both
// writes belong together: callers run this inside a transaction (see
// withTransaction) so a failure cannot leave a paid invoice that never
// extends Team. On the already-paid path it re-runs the guarded extension,
// so a row stuck paid-but-not-extended by an older crash heals on
// redelivery; it still reports false, as nothing newly transitioned.
async function settleInvoicePaid(db: Queryable, invoiceId: string, at: Date): Promise<boolean> {
  const paid = await db.one<Settlement>(
    "UPDATE invoices SET status = 'paid', paid_at = COALESCE(paid_at, $2), updated_at = now()" +
      " WHERE id = $1 AND status IN ('open', 'failed')" +
      " RETURNING org_id, amount_minor, period_start, period_end, due_at",
    [invoiceId, at],
  );
  if (!paid) {
    const existing = await invoiceById(db, invoiceId);
    if (existing?.status === "paid") await extendTeamForPeriod(db, existing);
    if (existing?.status === "void") return settleVoidPaid(db, existing, at);
    return false; // unknown invoice id, or already paid
  }
  await extendTeamForPeriod(db, paid);
  return true;
}

// A coupon voids the invoice it replaces, but its checkout page can still be open. If somebody pays there,
// they get the month they paid for on top of what they have.
async function settleVoidPaid(db: Queryable, invoice: Invoice, at: Date): Promise<boolean> {
  const paid = await db.exec(
    "UPDATE invoices SET status = 'paid', paid_at = $2, updated_at = now() WHERE id = $1 AND status = 'void'",
    [invoice.id, at],
  );
  if (!paid) return false;
  await db.exec(
    "UPDATE billing_accounts SET plan = 'team', subscription_status = 'active', trial_ends_at = NULL," +
      " current_period_end = greatest(current_period_end, $2) + interval '1 month', updated_at = now() WHERE org_id = $1",
    [invoice.org_id, at],
  );
  return true;
}

export async function markInvoicePaidByReference(
  db: Queryable,
  reference: string,
  now: Date = new Date(),
): Promise<boolean> {
  const invoiceId = invoiceIdFromReference(reference);
  if (!invoiceId) return false;
  return withTransaction(db, (tx) => settleInvoicePaid(tx, invoiceId, now));
}

// markInvoiceFailedByReference marks the named invoice failed and the
// organization past_due. The invoice stays payable: a later charge,
// checkout, or webhook still settles it. Idempotent like the paid helper.
// settleInvoiceFailed marks the invoice failed and the organization
// past_due, atomically with its caller transaction. Already-failed rows
// re-run the (idempotent) past_due update so a stuck row heals; already
// paid stays paid.
async function settleInvoiceFailed(db: Queryable, invoiceId: string): Promise<boolean> {
  const failed = await db.one<{ org_id: string }>(
    "UPDATE invoices SET status = 'failed', updated_at = now()" +
      " WHERE id = $1 AND status = 'open'" +
      " RETURNING org_id",
    [invoiceId],
  );
  if (!failed) {
    const existing = await invoiceById(db, invoiceId);
    if (existing?.status === "failed") {
      await db.exec(
        "UPDATE billing_accounts SET subscription_status = 'past_due', updated_at = now()" +
          " WHERE org_id = $1 AND plan = 'team'",
        [existing.org_id],
      );
    }
    return false; // unknown, already paid (paid stays paid), or already failed
  }
  await db.exec(
    "UPDATE billing_accounts SET subscription_status = 'past_due', updated_at = now()" +
      " WHERE org_id = $1 AND plan = 'team'",
    [failed.org_id],
  );
  return true;
}

export async function markInvoiceFailedByReference(
  db: Queryable,
  reference: string,
): Promise<boolean> {
  const invoiceId = invoiceIdFromReference(reference);
  if (!invoiceId) return false;
  return withTransaction(db, (tx) => settleInvoiceFailed(tx, invoiceId));
}

// collectInvoice drives collection for one stored invoice: it tries the
// saved authorization (the same Paystack reference, so a retry cannot
// double charge), and only on an explicit terminal failure — or when no
// card is saved — falls back to a hosted checkout. A paused/pending/
// unknown charge status, or an ambiguous transport error, leaves the
// invoice open with no checkout: the idempotent retry or the charge.success
// webhook settles it. An invoice that already has a hosted_url reuses it
// instead of minting a second transaction under the same reference
// (Paystack refuses a second initialize with a reference already used).
async function collectInvoice(
  deps: InvoiceDeps,
  invoice: Invoice,
  account: Awaited<ReturnType<typeof loadAccount>>,
  now: Date,
): Promise<Invoice> {
  if (invoice.status === "paid" || invoice.status === "void") return invoice;
  if (!account.customerEmail) return invoice;
  const reference = "invoice-" + invoice.id;

  if (account.card_saved && account.authorizationCode && invoice.amount_minor > 0) {
    try {
      const charge = await deps.paystack.tryCharge(account.customerEmail, account.authorizationCode, invoice.amount_minor, invoice.currency, reference);
      if (succeededChargeStatus(charge.status)) {
        await markInvoicePaidByReference(deps.db, reference, now);
        return (await invoiceById(deps.db, invoice.id)) ?? invoice;
      }
      // Any non-succeeded status (failed/processing/unknown) falls through to
      // a hosted checkout: the invoice stays open until one completion settles
      // it, so a racing charge and checkout cannot double-settle (idempotent by reference).
    } catch (err) {
      console.error("invoices: charging " + invoice.id + ": " + (err instanceof Error ? err.message : String(err)));
      if (!isTerminalChargeError(err)) {
        // Ambiguous: Paystack may have processed the charge. Leave the
        // invoice open for the idempotent retry / charge.success webhook.
        return (await invoiceById(deps.db, invoice.id)) ?? invoice;
      }
      // explicit Paystack 4xx decline: safe to fall through below
    }
  }

  if (invoice.hosted_url) return invoice;
  const checkout = await deps.paystack.createHostedCheckout({
    email: account.customerEmail,
    amountMinor: invoice.amount_minor,
    currency: invoice.currency,
    reference,
    metadata: { org_id: invoice.org_id, invoice_id: invoice.id, plan: "invoice" },
  });
  const hostedUrl = checkout.checkout_url || checkout.hosted_url || "";
  if (!hostedUrl) return invoice;
  const stored = await deps.db.exec(
    "UPDATE invoices SET hosted_url = $2, updated_at = now() WHERE id = $1 AND status IN ('open', 'failed')",
    [invoice.id, hostedUrl],
  );
  const refreshed = await invoiceById(deps.db, invoice.id);
  if (!refreshed) return invoice;
  if (refreshed.status === "paid" || refreshed.status === "void" || stored === 0) return refreshed;
  return refreshed;
}

// generateInvoice creates the invoice for an organization's current Team
// period and stores it. It returns the stored row — for a repeat call for
// the same period, the row already there — or null when there is nothing
// to bill: the organization is not on Team, its currency has no Team price,
// or it has no customer email to bill yet. The local row is inserted first
// (so Paystack calls can reference "invoice-<id>"), a saved authorization
// is charged, and a hosted checkout is created only when there is no saved
// card or the charge explicitly failed terminally; its URL is stored as
// hosted_url. A repeat call for a still-open period resumes collection
// (see collectInvoice).
export async function generateInvoice(deps: InvoiceDeps, orgId: string): Promise<Invoice | null> {
  const account = await loadAccount(deps.db, orgId);
  if (account.plan !== "team") return null;
  const amountMinor = TEAM_PRICE_MINOR[account.currency];
  if (!amountMinor) return null;

  const now = deps.now();
  // A paid invoice ending at the current boundary means this period has
  // already been covered (including the free month). Bill the next one.
  const boundary = account.current_period_end ?? account.trial_ends_at;
  const prepaid = boundary && await deps.db.one(
    "SELECT 1 FROM invoices WHERE org_id = $1 AND status = 'paid' AND period_end = $2 AND due_at = period_start LIMIT 1",
    [orgId, boundary],
  );
  if (prepaid && boundary > now) return null;
  const period = prepaid
    ? { start: boundary, end: addMonths(boundary, 1) }
    : invoicePeriod(account, now);
  const existing = await invoiceForPeriod(deps.db, orgId, period.start);
  if (existing) {
    // Resume collection for a still-payable invoice (an earlier attempt may
    // have died after the row was inserted, leaving it stuck and URL-less):
    // retry the saved-card charge, or mint/store a hosted checkout when
    // there is none yet. Paid/void rows are returned untouched.
    if ((existing.status === "open" || existing.status === "failed") && account.customerEmail) {
      return collectInvoice(deps, existing, account, now);
    }
    return existing;
  }

  if (!account.customerEmail) return null;

  let invoice: Invoice | undefined;
  try {
    invoice = (await deps.db.one(
      "INSERT INTO invoices (org_id, number, currency, amount_minor, status, hosted_url, period_start, period_end, due_at) " +
        "VALUES ($1, $2, $3, $4, 'open', NULL, $5, $6, $7) RETURNING " + COLUMNS,
      [orgId, invoiceNumber(orgId, period.start), account.currency, amountMinor, period.start, period.end, prepaid ? period.start : period.end],
    )) as Invoice | undefined;
  } catch (err) {
    if (isUniqueViolation(err)) return (await invoiceForPeriod(deps.db, orgId, period.start)) ?? null;
    throw err;
  }
  if (!invoice) return (await invoiceForPeriod(deps.db, orgId, period.start)) ?? null;

  return collectInvoice(deps, invoice, account, now);
}

// generateDueInvoices creates the invoice for every Team organization whose
// period has ended (or whose legacy trial has) and has none yet. Running it
// again creates nothing: the period is unique per organization. Legacy
// subscription organizations are excluded, as are organizations cancelling
// at period end, which must not be billed.
export async function generateDueInvoices(deps: InvoiceDeps): Promise<Invoice[]> {
  const due = await deps.db.query<{ org_id: string }>(
    "SELECT org_id FROM billing_accounts" +
      " WHERE plan = 'team' AND subscription_id IS NULL AND cancel_at_period_end = false" +
      " AND subscription_status IN ('active', 'past_due', 'converting', 'trialing')" +
      " AND ((current_period_end IS NOT NULL AND current_period_end <= $1)" +
      " OR (trial_ends_at IS NOT NULL AND trial_ends_at <= $1))" +
      " ORDER BY org_id",
    [deps.now()],
  );
  const created: Invoice[] = [];
  for (const row of due) {
    try {
      const invoice = await generateInvoice(deps, row.org_id);
      if (invoice) created.push(invoice);
    } catch (err) {
      console.error("invoices: generating for " + row.org_id + ": " + (err instanceof Error ? err.message : String(err)));
    }
  }

  return created;
}

// Grant the USD trial exactly once. The conditional update serializes
// concurrent starts. Its receipt and entitlement commit together, before
// any payment provider call. Existing checkouts must remain payable.
async function startTrial(deps: InvoiceDeps, orgId: string, email: string): Promise<boolean> {
  return withTransaction(deps.db, async tx => {
    const now = deps.now();
    const end = addMonths(now, 1);
    const claimed = await tx.exec(
      `UPDATE billing_accounts SET plan = 'team', subscription_status = 'trialing',
        trial_used = true, trial_ends_at = $2, current_period_end = $2,
        paystack_customer_email = $3, cancel_at_period_end = false, updated_at = now()
       WHERE org_id = $1 AND plan = 'free' AND currency = 'USD' AND NOT trial_used
         AND NOT card_saved AND subscription_id IS NULL
         AND NOT EXISTS (SELECT 1 FROM invoices WHERE org_id = $1 AND status <> 'void')`,
      [orgId, end, email],
    );
    if (!claimed) return false;
    await tx.exec(
      `INSERT INTO invoices (org_id, number, currency, amount_minor, status, period_start, period_end, due_at, paid_at)
       VALUES ($1, $2, 'USD', 0, 'paid', $3, $4, $3, $3)`,
      [orgId, "TRIAL-" + invoiceNumber(orgId, now), now, end],
    );
    return true;
  });
}

export async function startTeam(
  deps: InvoiceDeps,
  orgId: string,
  email: string,
  _urls?: { success: string; cancel: string },
): Promise<{ already?: boolean; url?: string }> {
  await deps.db.exec("INSERT INTO billing_accounts (org_id) VALUES ($1) ON CONFLICT DO NOTHING", [orgId]);
  if (await startTrial(deps, orgId, email)) return {};
  const account = await loadAccount(deps.db, orgId);
  if (account.plan === "team" && ["active", "trialing", "past_due"].includes(account.subscription_status)) return { already: true };
  if (await nextOpenInvoice(deps.db, orgId)) return resumeStart(deps, orgId, account.customerEmail || email);
  // charge_authorization must use the exact email the authorization was
  // created with; that email is also the initialize email, so store the
  // owner's once, here.
  const customerEmail = account.customerEmail || email;
  if (!account.customerEmail) {
    await deps.db.exec(
      "UPDATE billing_accounts SET paystack_customer_email = $2, updated_at = now() WHERE org_id = $1 AND paystack_customer_email IS NULL",
      [orgId, customerEmail],
    );
  }

  const amount = TEAM_PRICE_MINOR[account.currency];
  if (!amount) throw new BillingError("Team billing is not available in " + account.currency);
  const now = deps.now();
  const periodEnd = addMonths(now, 1);
  let invoice: Invoice | undefined;
  try {
    invoice = (await deps.db.one(
      "INSERT INTO invoices (org_id, number, currency, amount_minor, status, hosted_url, period_start, period_end, due_at) " +
        "VALUES ($1, $2, $3, $4, 'open', NULL, $5, $6, $6) RETURNING " + COLUMNS,
      [orgId, invoiceNumber(orgId, now), account.currency, amount, now, periodEnd],
    )) as Invoice | undefined;
  } catch (err) {
    if (isUniqueViolation(err)) return await resumeStart(deps, orgId, customerEmail);
    throw err;
  }
  if (!invoice) return { already: true };
  const paid = await collectInvoice(deps, invoice, { ...account, customerEmail, plan: account.plan }, now);
  return { url: paid.hosted_url ?? undefined };
}

// resumeStart re-opens collection for an invoice an earlier start left behind.
async function resumeStart(deps: InvoiceDeps, orgId: string, customerEmail: string): Promise<{ already?: boolean; url?: string }> {
  const existing = await deps.db.one<Invoice>(
    "SELECT " + COLUMNS + " FROM invoices WHERE org_id = $1 AND status IN ('open', 'failed') ORDER BY created_at DESC LIMIT 1",
    [orgId],
  );
  if (!existing) return { already: true };
  const account = { ...(await loadAccount(deps.db, orgId)), customerEmail };
  const invoice = await collectInvoice(deps, existing, account, deps.now());
  return { url: invoice.hosted_url ?? undefined };
}

export type CapturedAuthorization = {
  email?: string;
  authorizationCode?: string;
  brand?: string;
  last4?: string;
  reusable?: boolean;
};

// captureAuthorization stores the reusable Paystack authorization a
// successful charge created for an invoice's organization, so later
// months can charge it without a hosted page. Only a reusable
// authorization from a succeeded charge is stored; anything else (a
// bank-transfer payment, a non-reusable authorization) leaves the
// organization to pay by hosted checkout each month. The email stored is
// the exact email the authorization was created with, which
// charge_authorization requires. Called from the charge.success webhook
// in the same transaction that settles the invoice.
export async function captureAuthorization(
  db: Queryable,
  invoiceId: string,
  auth: CapturedAuthorization,
): Promise<boolean> {
  if (!auth.reusable || !auth.authorizationCode) return false;
  const invoice = await invoiceById(db, invoiceId);
  if (!invoice) return false;
  const changed = await db.exec(
    "UPDATE billing_accounts SET card_saved = true, paystack_authorization_code = $2, " +
      "paystack_customer_email = COALESCE(NULLIF($3, ''), paystack_customer_email), " +
      "card_brand = COALESCE(NULLIF($4, ''), card_brand), card_last4 = COALESCE(NULLIF($5, ''), card_last4), updated_at = now() " +
      "WHERE org_id = $1",
    [invoice.org_id, auth.authorizationCode, auth.email ?? "", auth.brand ?? "", auth.last4 ?? ""],
  );
  return changed > 0;
};
// listInvoices returns an organization's invoices, newest period first.
export async function listInvoices(db: Queryable, orgId: string, limit = 100): Promise<Invoice[]> {
  const bounded = Number.isFinite(limit) && limit > 0 ? Math.min(100, Math.floor(limit)) : 100;
  return db.query<Invoice>(
    "SELECT " + COLUMNS + " FROM invoices WHERE org_id = $1 ORDER BY period_start DESC, created_at DESC LIMIT $2",
    [orgId, bounded],
  );
}