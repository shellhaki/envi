// Billing routes act only on the caller's own personal organization, never one named in the request.

import { fail, throttled, tooMany, type Ctx } from "../http";
import { PaystackError, paystackInvoiceClient, verifyPaystackWebhook } from "../services/paystack";
import * as invoices from "../services/invoices";
import * as billing from "../services/billing";
import { redeemCoupon } from "../services/coupons";
import { applyEvent } from "../services/billingWebhook";
import {
  invoiceForOrg,
  invoiceIdFromReference,
  listInvoices,
  failedChargeStatus,
  isTerminalChargeError,
  markInvoicePaidByReference,
  nextOpenInvoice,
  publicInvoice,
  succeededChargeStatus,
} from "../services/invoices";

// ownedOrg finds the caller's personal organization and email, or returns the reply to send.
async function ownedOrg(c: Ctx): Promise<{ orgId: string; email: string } | Response> {
  const userId = c.get("userId");
  if (!userId) return fail(c, 403, "forbidden", "billing needs a signed-in person, not a service token");
  const row = await c.env.deps.db
    .one(
      `SELECT o.id, u.email FROM users u
         JOIN memberships m ON m.user_id = u.id AND m.role = 'owner'
         JOIN organizations o ON o.id = m.org_id AND o.type = 'personal'
        WHERE u.id = $1`,
      [userId],
    )
    .catch(() => undefined);
  if (!row) return fail(c, 500, "internal", "account unavailable");
  return { orgId: row.id, email: row.email };
}

// billingError hides internal and provider details from the user and logs
// them instead. Only known validation errors (BillingError / Refusal),
// whose messages are written to be shown, keep their message; everything
// else (database driver, fetch, JSON parse failures) is a generic failure.
function billingError(c: Ctx, err: unknown) {
  if (err instanceof PaystackError) {
    console.error(`billing ${c.req.path}: ${err.message}`);
    return fail(c, 502, "payment_provider", "the payment provider refused the request; try again shortly");
  }
  if (err instanceof billing.BillingError || err instanceof billing.Refusal) {
    return fail(c, 400, "billing", (err as Error).message);
  }
  console.error(`billing ${c.req.path}: ${err instanceof Error ? err.message : String(err)}`);
  return fail(c, 500, "internal", "billing failed; try again shortly");
}

function returnUrls(c: Ctx) {
  const base = (c.env.deps.config.paystack.returnUrl || c.env.deps.config.webUrl).replace(/\/+$/, "");
  return { success: `${base}/dashboard/billing`, cancel: `${base}/dashboard/billing?checkout=cancelled` };
}

// GET /billing
export async function overview(c: Ctx) {
  const org = await ownedOrg(c);
  if (org instanceof Response) return org;
  const deps = c.env.deps;
  try {
    const base = await billing.overview(deps, org.orgId);
    const invoices = await listInvoices(deps.db, org.orgId, 24);
    const next = await nextOpenInvoice(deps.db, org.orgId);
    return c.json({
      ...base,
      prices: { team: billing.TEAM_PRICE_MINOR[base.account.currency] ?? 0 },
      next_invoice: next ? publicInvoice(next) : null,
      invoices: invoices.map(publicInvoice),
    });
  } catch {
    return fail(c, 500, "internal", "billing unavailable");
  }
}

// POST /billing/invoices/:id/pay. Tries the saved authorization first;
// without one, or when the charge explicitly fails terminally, mints a
// hosted Paystack checkout for this invoice amount. A paused/pending/
// unknown charge outcome
// returns the still-open invoice with no checkout (see the charge block).
// Only the caller's own invoices can be
// paid: another organization's invoice is a 404, revealing nothing.
export async function payInvoice(c: Ctx) {
  const org = await ownedOrg(c);
  if (org instanceof Response) return org;
  const invoiceId = c.req.param("id") ?? "";
  if (!invoiceIdFromReference(invoiceId)) return fail(c, 404, "not_found", "invoice not found");
  const deps = c.env.deps;
  try {
    const invoice = await invoiceForOrg(deps.db, org.orgId, invoiceId);
    if (!invoice) return fail(c, 404, "not_found", "invoice not found");
    if (invoice.status === "paid" || invoice.status === "void") {
      return c.json({ charged: false, invoice: publicInvoice(invoice) });
    }
    const paystack = deps.paystack;
    if (!paystack) return fail(c, 502, "payment_provider", "the payment provider refused the request; try again shortly");

    const account = await billing.loadAccount(deps.db, org.orgId);
    const reference = "invoice-" + invoice.id;
    const urls = returnUrls(c);

    if (account.card_saved && account.customerEmail && account.authorizationCode && invoice.amount_minor > 0) {
      try {
        const charge = await paystack.chargeAuthorization(
          account.customerEmail,
          account.authorizationCode,
          invoice.amount_minor,
          invoice.currency,
          reference,
        );
        // A 2FA-paused charge is in flight, not settled and not declined.
        const status = charge.paused ? "processing" : charge.status;
        if (succeededChargeStatus(status)) {
          await markInvoicePaidByReference(deps.db, reference, deps.now());
          const paid = await invoiceForOrg(deps.db, org.orgId, invoiceId);
          return c.json({ charged: true, invoice: publicInvoice(paid ?? invoice) });
        }
        if (!failedChargeStatus(status)) {
          // Paused/pending/unknown: the charge may still settle at
          // Paystack. Minting a checkout now could charge the customer
          // twice, so return the still-open invoice with no checkout; the
          // idempotent retry (same reference) or the charge.success
          // webhook settles it.
          const pending = await invoiceForOrg(deps.db, org.orgId, invoiceId);
          return c.json({ charged: false, invoice: publicInvoice(pending ?? invoice) });
        }
        // Explicit failed status: safe to fall through to a hosted checkout.
      } catch (err) {
        console.error(`billing pay invoice ${invoice.id}: charge failed: ${err instanceof Error ? err.message : String(err)}`);
        if (!isTerminalChargeError(err)) {
          // Ambiguous transport failure: Paystack may have processed the
          // charge. Return the still-open invoice without a checkout.
          const pending = await invoiceForOrg(deps.db, org.orgId, invoiceId);
          return c.json({ charged: false, invoice: publicInvoice(pending ?? invoice) });
        }
        // Explicit Paystack 4xx decline: safe to fall through to a checkout.
      }
    }

    // Reuse the hosted checkout already minted for this invoice (at generation
    // or a previous Pay click): Paystack refuses a second initialize under
    // the same reference, which surfaced to users as a generic refusal.
    if (invoice.hosted_url) {
      return c.json({ charged: false, url: invoice.hosted_url, invoice: publicInvoice(invoice) });
    }
    const checkout = await paystack.initializeTransaction({
      email: account.customerEmail || org.email,
      amountMinor: invoice.amount_minor,
      currency: invoice.currency,
      reference,
      metadata: { org_id: org.orgId, invoice_id: invoice.id, plan: "invoice" },
      callbackUrl: urls.success,
    });
    const stored = await deps.db.exec(
      "UPDATE invoices SET hosted_url = $2, updated_at = now() WHERE id = $1 AND org_id = $3 AND status IN ('open', 'failed')",
      [invoice.id, checkout.checkout_url, org.orgId],
    );
    const updated = await invoiceForOrg(deps.db, org.orgId, invoiceId);
    if (!updated || updated.status === "paid" || updated.status === "void" || stored === 0) {
      // The guarded UPDATE matched no row (e.g. the invoice was paid by the
      // original charge's webhook while the checkout was being minted):
      // never hand out a still-payable link for a settled invoice.
      return c.json({ charged: false, invoice: publicInvoice(updated ?? invoice) });
    }
    return c.json({
      charged: false,
      url: checkout.checkout_url,
      invoice: publicInvoice(updated),
    });
  } catch (err) {
    return billingError(c, err);
  }
}

const MAX_WEBHOOK_BYTES = 5 << 20; // 5 MiB

// readWebhookBody streams the raw request body, counting bytes as they
// arrive and aborting (returning null) as soon as the limit is exceeded —
// before anything is buffered whole or verified. Counting raw bytes, not
// decoded characters, so multibyte payloads cannot sneak past. A declared
// Content-Length over the limit is refused by the caller before reading.
async function readWebhookBody(raw: Request): Promise<string | null> {
  const stream = raw.body;
  if (!stream) {
    const text = await raw.text();
    return new TextEncoder().encode(text).byteLength > MAX_WEBHOOK_BYTES ? null : text;
  }
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_WEBHOOK_BYTES) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

// POST /billing/team starts an eligible USD trial without a checkout.
// Returning customers and other currencies keep the paid checkout flow.
export async function startTeam(c: Ctx) {
  const org = await ownedOrg(c);
  if (org instanceof Response) return org;
  const deps = c.env.deps;
  if (!deps.paystack) return fail(c, 502, "payment_provider", "the payment provider refused the request; try again shortly");
  const base = (deps.config.paystack.returnUrl || deps.config.webUrl).replace(/\/+$/, "");
  const urls = { success: `${base}/dashboard/billing`, cancel: `${base}/dashboard/billing?checkout=cancelled` };
  try {
    const result = await invoices.startTeam(
      { db: deps.db, now: () => deps.now(), paystack: paystackInvoiceClient(deps.paystack, urls) },
      org.orgId,
      org.email,
      urls,
    );
    if (result.already) return c.json({ started: false });
    return c.json({ started: true, url: result.url });
  } catch (err) {
    return billingError(c, err);
  }
}

// POST /billing/redeem turns a coupon code into free months of Team. No card is involved.
export async function redeem(c: Ctx) {
  const org = await ownedOrg(c);
  if (org instanceof Response) return org;
  const deps = c.env.deps;
  if (!deps.paystack) return fail(c, 400, "billing", "billing is off here, so there is nothing to redeem");
  if (await throttled(c, "coupon:" + c.get("userId"), 10, 3600)) return tooMany(c);
  const body = await c.req.json().catch(() => null);
  try {
    return c.json(await redeemCoupon(deps, org.orgId, String(body?.code ?? "")));
  } catch (err) {
    return billingError(c, err);
  }
}

// POST /webhooks/paystack. Paystack retries on 500 but not on 400, so 400
// is only for a bad signature.
export async function webhook(c: Ctx) {
  const deps = c.env.deps;
  if (!deps.paystack) return c.body(null, 404);
  // The signature covers these exact bytes, so read them whole and raw rather than decoding JSON.
  // A body over 5 MiB is refused with 413 rather than cut short, which would only fail the signature.
  const declared = Number(c.req.header("content-length") ?? "");
  if (Number.isFinite(declared) && declared > MAX_WEBHOOK_BYTES) {
    return fail(c, 413, "too_large", "webhook body too large");
  }
  const body = await readWebhookBody(c.req.raw);
  if (body === null) return fail(c, 413, "too_large", "webhook body too large");
  let event;
  try {
    event = await verifyPaystackWebhook(deps.config.paystack.webhookSecret, deps.config.paystack.secretKey, c.req.raw.headers, body, deps.now());
  } catch {
    return fail(c, 400, "bad_signature", "signature does not verify");
  }
  try {
    await applyEvent(deps, event);
  } catch {
    return fail(c, 500, "internal", "could not apply event");
  }
  return c.body(null, 200);
}