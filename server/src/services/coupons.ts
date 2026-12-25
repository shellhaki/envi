// Coupons give a workspace free months of Team, once each, without a card.

import type { Db, Queryable } from "../db";
import type { Deps } from "../deps";
import { BillingError, loadAccount } from "./billing";
import { addMonths } from "./invoices";

const MAX_MONTHS = 5;
const MAX_AT_ONCE = 50;
const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // without I, L, O, 0 and 1, which look alike

// newCode returns a code like ENVI-7KQM-2XWP-H4RT. 12 random characters are far too many to guess.
function newCode(): string {
  let code = "";
  while (code.length < 12) {
    const [byte] = crypto.getRandomValues(new Uint8Array(1));
    if (byte < 248) code += LETTERS[byte % LETTERS.length]; // 248 is 8 × 31, so every letter is equally likely
  }
  return "ENVI-" + code.match(/.{4}/g)!.join("-");
}

// readCode accepts a code however it was typed: lower case, spaces, no dashes.
function readCode(typed: string): string {
  const letters = typed.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^ENVI/, "");
  return letters.length === 12 ? "ENVI-" + letters.match(/.{4}/g)!.join("-") : "";
}

// redeemCoupon uses up the code and adds its months to what the workspace already has.
export async function redeemCoupon(deps: Deps, orgId: string, typed: string): Promise<{ months: number; until: Date }> {
  return deps.db.transaction(async (tx) => {
    const now = deps.now();
    // One statement claims the code, so two people using it at the same moment can't both get it.
    const coupon = await tx.one<{ months: number }>(
      `UPDATE coupons SET redeemed_at = $2, redeemed_org = $3
        WHERE code = $1 AND redeemed_at IS NULL AND cancelled_at IS NULL RETURNING months`,
      [readCode(typed), now, orgId],
    );
    if (!coupon) throw new BillingError("This code doesn’t work. Check it for typing mistakes. It may also be used or cancelled already.");

    await tx.exec("INSERT INTO billing_accounts (org_id) VALUES ($1) ON CONFLICT DO NOTHING", [orgId]);
    await tx.one("SELECT org_id FROM billing_accounts WHERE org_id = $1 FOR UPDATE", [orgId]);
    const account = await loadAccount(tx, orgId);

    const end = account.current_period_end ?? account.trial_ends_at;
    const running = account.plan === "team" && end !== null && end > now && ["active", "trialing"].includes(account.subscription_status);
    const until = addMonths(running ? end : now, coupon.months);
    // Team that is already paid for just gets longer. Somebody who pays by card stays a customer afterwards.
    // For everyone else Team ends with the coupon, so a free month never turns into a bill.
    const keepAsIs = running && account.subscription_status === "active";
    const ends = keepAsIs ? account.cancel_at_period_end : !(account.plan === "team" && account.card_saved);
    await tx.exec(
      `UPDATE billing_accounts SET plan = 'team', subscription_status = 'active', current_period_end = $2,
              trial_ends_at = NULL, conversion_attempts = 0, cancel_at_period_end = $3, updated_at = now()
        WHERE org_id = $1`,
      [orgId, until, ends],
    );
    // The coupon covers what was still to pay.
    if (!keepAsIs) await tx.exec("UPDATE invoices SET status = 'void', updated_at = now() WHERE org_id = $1 AND status IN ('open', 'failed')", [orgId]);
    return { months: coupon.months, until };
  });
}

// endFinishedPlans moves workspaces whose coupon is over back to Free. Runs hourly.
export async function endFinishedPlans(deps: Deps): Promise<number> {
  return deps.db.exec(
    `UPDATE billing_accounts SET plan = 'free', subscription_status = '', current_period_end = NULL,
            cancel_at_period_end = false, updated_at = now()
      WHERE plan = 'team' AND cancel_at_period_end AND subscription_id IS NULL AND current_period_end <= $1`,
    [deps.now()],
  );
}

const list = (db: Queryable) =>
  db.query("SELECT id, code, months, sent_to, created_at, redeemed_at FROM coupons WHERE cancelled_at IS NULL ORDER BY created_at DESC, code LIMIT 200");

const whole = (n: unknown, most: number) => (Number.isInteger(n) && (n as number) >= 1 && (n as number) <= most ? (n as number) : 0);
const isId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/.test(id);

// couponDesk answers the Envi admin page: read the list, make coupons, note where one was sent, cancel one.
// It says that a coupon was used, not by whom.
export async function couponDesk(db: Db, request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  const refuse = () => Response.json({ error: "invalid" }, { status: 400 });
  if (request.method === "GET") return Response.json(await list(db));
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

  if (pathname === "/create") {
    const months = whole(body.months, MAX_MONTHS), count = whole(body.count, MAX_AT_ONCE);
    if (!months || !count) return refuse();
    const codes = Array.from({ length: count }, newCode);
    await db.exec("INSERT INTO coupons (code, months) SELECT unnest($1::text[]), $2", [codes, months]);
    return Response.json({ codes });
  }
  if (!isId(body.id)) return refuse();
  if (pathname === "/sent" && typeof body.email === "string") {
    return Response.json({ ok: (await db.exec("UPDATE coupons SET sent_to = $2 WHERE id = $1", [body.id, body.email])) > 0 });
  }
  if (pathname === "/cancel") {
    const done = await db.exec("UPDATE coupons SET cancelled_at = now() WHERE id = $1 AND redeemed_at IS NULL AND cancelled_at IS NULL", [body.id]);
    return Response.json({ ok: done > 0 });
  }
  return refuse();
}
