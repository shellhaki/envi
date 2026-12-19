import { describe, expect, test } from "bun:test";
import { money, paystackInvoiceClient, signPaystackWebhook, type InitializeInput, type Paystack } from "../src/services/paystack";
import {
  captureAuthorization,
  generateDueInvoices,
  generateInvoice,
  listInvoices,
  startTeam,
  type CreateHostedCheckoutInput,
  type InvoiceDeps,
  type PaystackInvoiceClient,
} from "../src/services/invoices";
import { call, newUser, testDeps, type TestDeps } from "./helpers";

// A local fake implementing the invoice client interface on the real
// Paystack rails: a saved-authorization charge, or a hosted checkout as
// fallback.
class FakePaystackInvoices implements PaystackInvoiceClient {
  calls: string[] = [];
  chargeInputs: { email: string; authorizationCode: string; amountMinor: number; currency: string; reference: string }[] = [];
  checkoutInputs: CreateHostedCheckoutInput[] = [];
  chargeStatus = "processing";
  failCharge = false;
  private counter = 0;

  async tryCharge(email: string, authorizationCode: string, amountMinor: number, currency: string, reference: string) {
    this.calls.push(`charge ${email} ${currency} ${money(amountMinor)} ${reference}`);
    this.chargeInputs.push({ email, authorizationCode, amountMinor, currency, reference });
    if (this.failCharge) throw new Error("card declined");
    return { id: `ch_${++this.counter}`, status: this.chargeStatus };
  }

  async createHostedCheckout(input: CreateHostedCheckoutInput) {
    this.calls.push(`checkout ${input.email} ${input.currency} ${money(input.amountMinor)} ${input.reference}`);
    this.checkoutInputs.push(input);
    return {
      checkout_id: `chk_${++this.counter}`,
      checkout_url: `https://pay.test/checkout/${input.metadata.invoice_id}`,
    };
  }
}

// A fake Paystack for the HTTP routes, implementing the client in paystack.ts.
class FakePaystackHttp implements Paystack {
  live = false;
  calls: string[] = [];
  chargeStatus = "processing";
  failCharge = false;
  chargeInputs: { email: string; authorizationCode: string; amountMinor: number; currency: string; reference: string }[] = [];
  checkoutInputs: InitializeInput[] = [];

  async chargeAuthorization(email: string, authorizationCode: string, minor: number, currency: string, reference: string) {
    this.calls.push(`charge ${email} ${currency} ${money(minor)} ${reference}`);
    this.chargeInputs.push({ email, authorizationCode, amountMinor: minor, currency, reference });
    if (this.failCharge) throw new Error("card declined");
    return { id: `ch_${reference}`, status: this.chargeStatus };
  }

  async initializeTransaction(input: InitializeInput) {
    this.calls.push(`checkout ${input.email} ${input.currency} ${money(input.amountMinor)} ${input.reference}`);
    this.checkoutInputs.push(input);
    return { checkout_id: "chk_http_1", checkout_url: `https://pay.test/checkout/${input.metadata.invoice_id}` };
  }
}

const WEBHOOK_SECRET = "whsec_test_invoices";

function httpDeps(paystack: FakePaystackHttp) {
  return testDeps(
    { paystack: { secretKey: "sk_test_http", webhookSecret: WEBHOOK_SECRET, returnUrl: "" } },
    paystack,
  );
}

const NOW = new Date("2026-11-15T12:00:00Z");
const PERIOD_END = new Date("2026-11-01T00:00:00Z"); // the finished month ends here

function invoiceDeps(deps: TestDeps, paystack: FakePaystackInvoices): InvoiceDeps {
  return { db: deps.db, now: () => NOW, paystack };
}

// teamOrg puts a fresh user's organization on Team in NGN, due for its
// November invoice, with a Paystack email and authorization to bill.
async function teamOrg(
  deps: TestDeps,
  periodEnd: Date = PERIOD_END,
  opts: { cardSaved?: boolean; trialUsed?: boolean } = {},
) {
  const owner = await newUser(deps);
  await deps.db.exec(
    `INSERT INTO billing_accounts (org_id, plan, currency, subscription_status, current_period_end, paystack_customer_email, paystack_authorization_code, card_saved, trial_used)
     VALUES ($1, 'team', 'NGN', 'active', $2, $3, $4, $5, $6)
     ON CONFLICT (org_id) DO UPDATE
       SET plan = 'team', currency = 'NGN', subscription_status = 'active',
           current_period_end = $2, paystack_customer_email = $3, paystack_authorization_code = $4, card_saved = $5, trial_used = $6`,
    [owner.orgId, periodEnd, owner.email, `auth_${owner.email}`, opts.cardSaved ?? false, opts.trialUsed ?? false],
  );
  return owner;
}

async function account(deps: TestDeps, orgId: string) {
  return deps.db.one(
    `SELECT plan, subscription_status, current_period_end, trial_used, card_saved, card_brand, card_last4, paystack_authorization_code FROM billing_accounts WHERE org_id = $1`,
    [orgId],
  );
}

// openInvoice generates a payable invoice for a fresh Team org.
async function openInvoice(
  deps: TestDeps,
  paystack: FakePaystackInvoices,
  opts: { cardSaved?: boolean; trialUsed?: boolean } = {},
) {
  const owner = await teamOrg(deps, PERIOD_END, opts);
  const invoice = await generateInvoice(invoiceDeps(deps, paystack), owner.orgId);
  expect(invoice).toMatchObject({ org_id: owner.orgId, amount_minor: 10000, status: "open" });
  return { owner, invoice: invoice! };
}

let whCounter = 0;
async function deliver(deps: TestDeps, event: string, data: object) {
  const body = JSON.stringify({ event, data });
  const signature = await signPaystackWebhook(WEBHOOK_SECRET, body, new Date());
  return call(deps, "/webhooks/paystack", { method: "POST", body, headers: { "Paystack-Signature": signature } });
}

function chargeSuccessData(reference: string, email: string) {
  return {
    reference,
    status: "success",
    amount: 10000,
    currency: "NGN",
    customer: { email },
    authorization: { authorization_code: "auth_code_1", brand: "visa", last4: "4242", reusable: true },
  };
}

describe("invoices", () => {
  test("generating creates the row and a hosted checkout", async () => {
    const deps = await testDeps();
    const paystack = new FakePaystackInvoices();
    const owner = await teamOrg(deps);

    const invoice = await generateInvoice(invoiceDeps(deps, paystack), owner.orgId);

    expect(invoice).toMatchObject({
      org_id: owner.orgId,
      currency: "NGN",
      amount_minor: 10000,
      status: "open",
    });
    expect(invoice!.hosted_url).toBe("https://pay.test/checkout/" + invoice!.id);
    expect(invoice!.period_start.getTime()).toBe(new Date("2026-10-01T00:00:00Z").getTime());
    expect(invoice!.period_end.getTime()).toBe(PERIOD_END.getTime());
    expect(paystack.calls).toEqual([`checkout ${owner.email} NGN 100.00 invoice-${invoice!.id}`]);
    expect(paystack.checkoutInputs[0]).toMatchObject({
      email: owner.email,
      amountMinor: 10000,
      currency: "NGN",
      reference: `invoice-${invoice!.id}`,
      metadata: { org_id: owner.orgId, invoice_id: invoice!.id, plan: "invoice" },
    });
    expect(paystack.chargeInputs).toEqual([]);

    const listed = await listInvoices(deps.db, owner.orgId);
    expect(listed).toHaveLength(1);
    expect(listed[0]!.number).toBe(invoice!.number);
  });

  test("generating again for the same period is a no-op", async () => {
    const deps = await testDeps();
    const paystack = new FakePaystackInvoices();
    const owner = await teamOrg(deps);

    const first = await generateInvoice(invoiceDeps(deps, paystack), owner.orgId);
    const again = await generateInvoice(invoiceDeps(deps, paystack), owner.orgId);

    expect(again!.id).toBe(first!.id);
    expect(paystack.calls).toHaveLength(1);
    const rows = await deps.db.one(`SELECT count(*) AS n FROM invoices WHERE org_id = $1`, [owner.orgId]);
    expect(rows!.n).toBe(1);
  });

  test("a free organization gets no invoice", async () => {
    const deps = await testDeps();
    const paystack = new FakePaystackInvoices();
    const owner = await newUser(deps);

    expect(await generateInvoice(invoiceDeps(deps, paystack), owner.orgId)).toBeNull();
    expect(paystack.calls).toEqual([]);
  });

  test("generateDueInvoices bills only due Team organizations, once", async () => {
    const deps = await testDeps();
    const paystack = new FakePaystackInvoices();
    const due = await teamOrg(deps);
    const notDue = await teamOrg(deps, new Date("2027-01-01T00:00:00Z"));

    // Earlier tests left due Team organizations in the shared test database;
    // this run must bill the due one, not the not-yet-due one, exactly once.
    const created = await generateDueInvoices(invoiceDeps(deps, paystack));
    expect(created.map((i) => i.org_id)).toContain(due.orgId);
    expect(created.map((i) => i.org_id)).not.toContain(notDue.orgId);
    const dueCalls = () => paystack.calls.filter((c) => c.includes(due.email)).length;
    expect(dueCalls()).toBe(1);

    await generateDueInvoices(invoiceDeps(deps, paystack));
    expect(dueCalls()).toBe(1);
    expect(await listInvoices(deps.db, due.orgId)).toHaveLength(1);
    expect(await listInvoices(deps.db, notDue.orgId)).toHaveLength(0);
  });

  test("a saved authorization that charges successfully settles the generated invoice", async () => {
    const deps = await testDeps();
    const paystack = new FakePaystackInvoices();
    paystack.chargeStatus = "success";
    const owner = await teamOrg(deps, PERIOD_END, { cardSaved: true, trialUsed: true });

    const invoice = await generateInvoice(invoiceDeps(deps, paystack), owner.orgId);

    expect(invoice).toMatchObject({ amount_minor: 10000, status: "paid" });
    expect(paystack.chargeInputs).toHaveLength(1);
    expect(paystack.checkoutInputs).toEqual([]);
    const renewed = await account(deps, owner.orgId);
    expect(new Date(renewed!.current_period_end).getTime()).toBe(new Date("2026-12-01T00:00:00Z").getTime());
  });

  test("an existing paid plan never gets a trial at renewal", async () => {
    const deps = await testDeps();
    const paystack = new FakePaystackInvoices();
    // Card saved (charge still processing at Paystack), trial unused.
    const owner = await teamOrg(deps, PERIOD_END, { cardSaved: true, trialUsed: false });

    const invoice = await generateInvoice(invoiceDeps(deps, paystack), owner.orgId);

    expect(invoice).toMatchObject({ org_id: owner.orgId, currency: "NGN", amount_minor: 10000, status: "open" });
    expect(paystack.chargeInputs).toHaveLength(1);
    expect(paystack.checkoutInputs).toHaveLength(1);
    expect(paystack.checkoutInputs[0]).toMatchObject({
      amountMinor: 10000,
      currency: "NGN",
      reference: `invoice-${invoice!.id}`,
    });
    expect(paystack.calls).toContain(`checkout ${owner.email} NGN 100.00 invoice-${invoice!.id}`);
    expect(await account(deps, owner.orgId)).toMatchObject({ trial_used: false });
  });

  test("charge.success for invoice-<id> activates Team once and captures the authorization", async () => {
    const http = new FakePaystackHttp();
    const deps = await httpDeps(http);
    const gen = new FakePaystackInvoices();
    const { owner, invoice } = await openInvoice(deps, gen);

    const send = () => deliver(deps, "charge.success", chargeSuccessData(`invoice-${invoice.id}`, owner.email));
    expect((await send()).status).toBe(200);

    const rows = await listInvoices(deps.db, owner.orgId);
    expect(rows[0]).toMatchObject({ status: "paid" });
    const renewed = await account(deps, owner.orgId);
    expect(renewed).toMatchObject({
      plan: "team",
      subscription_status: "active",
      card_saved: true,
      card_brand: "visa",
      card_last4: "4242",
      paystack_authorization_code: "auth_code_1",
    });
    expect(new Date(renewed!.current_period_end).getTime()).toBe(new Date("2026-12-01T00:00:00Z").getTime());

    // The billing page shows the same renewal.
    const overview = await call(deps, "/billing", { token: owner.token });
    expect(overview.json.account.subscription_status).toBe("active");
    expect(overview.json.account.current_period_end).toStartWith("2026-12-01");
    expect(overview.json.prices).toEqual({ team: 10000 });
    expect(overview.json.account).not.toHaveProperty("paystack_authorization_code");

    // Redelivery is acknowledged and renews nothing further.
    expect((await send()).status).toBe(200);
    expect(new Date((await account(deps, owner.orgId))!.current_period_end).getTime()).toBe(
      new Date("2026-12-01T00:00:00Z").getTime(),
    );
  });

  test("a failed-charge event changes nothing, and a later success still settles", async () => {
    const http = new FakePaystackHttp();
    const deps = await httpDeps(http);
    const gen = new FakePaystackInvoices();
    const { owner, invoice } = await openInvoice(deps, gen);

    // Paystack sends no reliable charge.failed event; declines are read from
    // the synchronous charge reply. If one ever arrives, it must not mark
    // the organization past_due or settle anything.
    expect((await deliver(deps, "charge.failed", { reference: `invoice-${invoice.id}` })).status).toBe(200);
    expect((await listInvoices(deps.db, owner.orgId))[0]).toMatchObject({ status: "open" });
    expect(await account(deps, owner.orgId)).toMatchObject({ subscription_status: "active" });
    expect(new Date((await account(deps, owner.orgId))!.current_period_end).getTime()).toBe(PERIOD_END.getTime());

    expect((await deliver(deps, "charge.success", chargeSuccessData(`invoice-${invoice.id}`, owner.email))).status).toBe(200);
    expect((await listInvoices(deps.db, owner.orgId))[0]).toMatchObject({ status: "paid" });
    expect(await account(deps, owner.orgId)).toMatchObject({ subscription_status: "active" });
    expect(new Date((await account(deps, owner.orgId))!.current_period_end).getTime()).toBe(
      new Date("2026-12-01T00:00:00Z").getTime(),
    );
  });

  test("a webhook for an unknown invoice is acknowledged as a no-op", async () => {
    const http = new FakePaystackHttp();
    const deps = await httpDeps(http);
    const res = await deliver(deps, "charge.success", { reference: "invoice-00000000-0000-4000-8000-000000000001" });
    expect(res.status).toBe(200);
  });

  test("GET /billing carries the Team price and public invoices", async () => {
    const deps = await testDeps();
    const paystack = new FakePaystackInvoices();
    const { owner, invoice } = await openInvoice(deps, paystack);

    const res = await call(deps, "/billing", { token: owner.token });

    expect(res.status).toBe(200);
    expect(res.json.enabled).toBe(false);
    expect(res.json.prices).toEqual({ team: 10000 });
    expect(res.json.next_invoice).toMatchObject({ id: invoice.id, status: "open", amount_minor: 10000 });
    expect(res.json.invoices).toHaveLength(1);
    expect(res.json.invoices[0]).toMatchObject({
      id: invoice.id,
      number: invoice.number,
      currency: "NGN",
      amount_minor: 10000,
      status: "open",
      hosted_url: `https://pay.test/checkout/${invoice.id}`,
      period_start: "2026-10-01T00:00:00.000Z",
      period_end: "2026-11-01T00:00:00.000Z",
    });
    expect(res.json.invoices[0]).not.toHaveProperty("org_id");
    expect(typeof res.json.invoices[0].created_at).toBe("string");
  });

  test("paying with a saved authorization charges Paystack and renews Team", async () => {
    const http = new FakePaystackHttp();
    http.chargeStatus = "success";
    const deps = await httpDeps(http);
    const gen = new FakePaystackInvoices();
    const { owner, invoice } = await openInvoice(deps, gen, { cardSaved: true, trialUsed: true });

    const res = await call(deps, `/billing/invoices/${invoice.id}/pay`, { method: "POST", token: owner.token });

    expect(res.status).toBe(200);
    expect(res.json.charged).toBe(true);
    expect(res.json.url).toBeUndefined();
    expect(res.json.invoice).toMatchObject({
      id: invoice.id,
      status: "paid",
      amount_minor: 10000,
      currency: "NGN",
      period_start: "2026-10-01T00:00:00.000Z",
      period_end: "2026-11-01T00:00:00.000Z",
    });
    expect(http.chargeInputs).toEqual([
      {
        email: owner.email,
        authorizationCode: `auth_${owner.email}`,
        amountMinor: 10000,
        currency: "NGN",
        reference: `invoice-${invoice.id}`,
      },
    ]);
    expect(http.checkoutInputs).toEqual([]);
    expect(await account(deps, owner.orgId)).toMatchObject({ plan: "team", subscription_status: "active" });
    expect(new Date((await account(deps, owner.orgId))!.current_period_end).getTime()).toBe(
      new Date("2026-12-01T00:00:00Z").getTime(),
    );

    // Paying a paid invoice is a no-op and charges nothing again.
    const again = await call(deps, `/billing/invoices/${invoice.id}/pay`, { method: "POST", token: owner.token });
    expect(again.json).toMatchObject({ charged: false, invoice: { id: invoice.id, status: "paid" } });
    expect(http.chargeInputs).toHaveLength(1);
  });

  test("paying with no saved authorization reuses the hosted checkout", async () => {
    const http = new FakePaystackHttp();
    const deps = await httpDeps(http);
    const gen = new FakePaystackInvoices();
    const { owner, invoice } = await openInvoice(deps, gen);

    const res = await call(deps, `/billing/invoices/${invoice.id}/pay`, { method: "POST", token: owner.token });

    expect(res.status).toBe(200);
    expect(res.json.charged).toBe(false);
    expect(res.json.url).toBe(`https://pay.test/checkout/${invoice.id}`);
    expect(res.json.invoice).toMatchObject({
      id: invoice.id,
      status: "open",
      amount_minor: 10000,
      hosted_url: `https://pay.test/checkout/${invoice.id}`,
    });
    expect(http.chargeInputs).toEqual([]);
    // Generation already minted the hosted checkout; Pay reuses it instead
    // of minting a second transaction under the same reference (Paystack
    // refuses a duplicate reference).
    expect(http.checkoutInputs).toHaveLength(0);
    // Nothing was settled: the period does not move.
    expect(new Date((await account(deps, owner.orgId))!.current_period_end).getTime()).toBe(PERIOD_END.getTime());
  });

  test("paying another organization's or an unknown invoice is a 404", async () => {
    const http = new FakePaystackHttp();
    const deps = await httpDeps(http);
    const gen = new FakePaystackInvoices();
    const { invoice } = await openInvoice(deps, gen);
    const stranger = await newUser(deps);

    const theirs = await call(deps, `/billing/invoices/${invoice.id}/pay`, { method: "POST", token: stranger.token });
    expect(theirs.status).toBe(404);
    expect(theirs.json.code).toBe("not_found");

    const unknown = await call(deps, `/billing/invoices/00000000-0000-4000-8000-000000000001/pay`, {
      method: "POST",
      token: stranger.token,
    });
    expect(unknown.status).toBe(404);

    const noAuth = await call(deps, `/billing/invoices/${invoice.id}/pay`, { method: "POST" });
    expect(noAuth.status).toBe(401);
    expect(http.calls).toEqual([]);
  });
});

describe("start Team", () => {
  const urls = { success: "https://envi.test/dashboard/billing", cancel: "https://envi.test/dashboard/billing?checkout=cancelled" };

  test("USD Team starts once without a card, then bills $4 per month in advance", async () => {
    const http = new FakePaystackHttp();
    const deps = await httpDeps(http);
    const user = await newUser(deps);
    let now = new Date("2027-01-31T12:00:00Z");
    const client = { db: deps.db, now: () => now, paystack: paystackInvoiceClient(http, urls) };
    const start = () => startTeam(client, user.orgId, user.email, urls);
    const starts = await Promise.all([start(), start()]);
    expect(starts.filter(s => s.already)).toHaveLength(1);
    expect(starts.every(s => !s.url)).toBe(true);
    expect(http.calls).toEqual([]);
    const trial = await account(deps, user.orgId);
    expect(trial).toMatchObject({ plan: "team", trial_used: true, subscription_status: "trialing", card_saved: false });
    expect(trial!.current_period_end.toISOString()).toBe("2027-02-28T12:00:00.000Z");
    expect(await listInvoices(deps.db, user.orgId)).toMatchObject([{ amount_minor: 0, status: "paid" }]);
    now = new Date("2027-02-28T11:59:59Z");
    expect(await generateInvoice(client, user.orgId)).toBeNull();
    expect(http.calls).toEqual([]);

    now = new Date("2027-02-28T12:00:00Z");
    const due = (await generateDueInvoices(client)).find(i => i.org_id === user.orgId)!;
    expect(due).toMatchObject({ amount_minor: 400, currency: "USD", status: "open" });
    expect(due.period_start.toISOString()).toBe(now.toISOString());
    expect(due.period_end.toISOString()).toBe("2027-03-28T12:00:00.000Z");
    expect((await generateInvoice(client, user.orgId))?.id).toBe(due.id);
    expect(http.checkoutInputs.filter(i => i.email === user.email)).toHaveLength(1);
    const event = { ...chargeSuccessData("invoice-" + due.id, user.email), currency: "USD", amount: 400 };
    expect((await deliver(deps, "charge.success", event)).status).toBe(200);
    expect((await deliver(deps, "charge.success", event)).status).toBe(200);
    const paid = await account(deps, user.orgId);
    expect(paid).toMatchObject({ subscription_status: "active", card_saved: true });
    expect(paid!.current_period_end.toISOString()).toBe(due.period_end.toISOString());

    now = due.period_end;
    http.chargeStatus = "success";
    const renewal = await generateInvoice(client, user.orgId);
    expect(renewal).toMatchObject({ amount_minor: 400, status: "paid" });
    expect(http.chargeInputs.filter(i => i.email === user.email)).toHaveLength(1);
    expect((await account(deps, user.orgId))!.current_period_end.toISOString()).toBe("2027-04-28T12:00:00.000Z");
    expect(await generateInvoice(client, user.orgId)).toBeNull();
  });

  test("POST /billing/team activates the trial without redirecting to checkout", async () => {
    const http = new FakePaystackHttp();
    const deps = await httpDeps(http);
    const user = await newUser(deps);
    const start = () => call(deps, "/billing/team", { method: "POST", token: user.token });
    expect((await start()).json).toEqual({ started: true });
    expect((await start()).json).toEqual({ started: false });
    expect(http.calls).toEqual([]);
    await deps.db.exec("UPDATE billing_accounts SET plan='free', subscription_status='' WHERE org_id=$1", [user.orgId]);
    const again = await start();
    expect(again.json.url).toBeTruthy();
    expect(http.checkoutInputs[0]?.amountMinor).toBe(400);
  });

  test("a free NGN workspace pays the discounted first month at checkout", async () => {
    const http = new FakePaystackHttp();
    const deps = await httpDeps(http);
    const user = await newUser(deps);
    await deps.db.exec("INSERT INTO billing_accounts (org_id, currency) VALUES ($1, 'NGN') ON CONFLICT DO NOTHING", [user.orgId]);
    const started = await startTeam(
      { db: deps.db, now: () => new Date(), paystack: paystackInvoiceClient(http, urls) },
      user.orgId,
      user.email,
      urls,
    );
    expect(started.url).toBeTruthy();
    const invoices = await listInvoices(deps.db, user.orgId);
    expect(invoices[0]).toMatchObject({ currency: "NGN", amount_minor: 10000, status: "open" });
    expect(http.checkoutInputs[0]).toMatchObject({ amountMinor: 10000, currency: "NGN" });
  });

  test("a workspace already on Team is not started again", async () => {
    const deps = await testDeps();
    const owner = await teamOrg(deps);
    await deps.db.exec("UPDATE billing_accounts SET subscription_status = 'active' WHERE org_id = $1", [owner.orgId]);
    const started = await startTeam(
      { db: deps.db, now: () => new Date(), paystack: new FakePaystackInvoices() },
      owner.orgId,
      owner.email,
      urls,
    );
    expect(started).toEqual({ already: true });
  });

  test("captureAuthorization stores only a reusable authorization, for the invoice's organization", async () => {
    const deps = await testDeps();
    const gen = new FakePaystackInvoices();
    const { owner, invoice } = await openInvoice(deps, gen);

    expect(
      await captureAuthorization(deps.db, invoice.id, {
        email: owner.email,
        authorizationCode: "auth_code_9",
        brand: "visa",
        last4: "4242",
        reusable: false,
      }),
    ).toBe(false);
    expect(await account(deps, owner.orgId)).toMatchObject({ card_saved: false });

    expect(
      await captureAuthorization(deps.db, invoice.id, {
        email: owner.email,
        authorizationCode: "auth_code_9",
        brand: "visa",
        last4: "4242",
        reusable: true,
      }),
    ).toBe(true);
    expect(await account(deps, owner.orgId)).toMatchObject({
      card_saved: true,
      card_brand: "visa",
      card_last4: "4242",
      paystack_authorization_code: "auth_code_9",
    });

    expect(await captureAuthorization(deps.db, "00000000-0000-4000-8000-000000000001", { authorizationCode: "auth_x", reusable: true })).toBe(false);
  });
});
