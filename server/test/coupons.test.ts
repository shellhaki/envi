import { expect, test } from "bun:test";
import { billingPass } from "../src/services/billing";
import { couponDesk } from "../src/services/coupons";
import { listInvoices, markInvoicePaidByReference } from "../src/services/invoices";
import { call, FakePaystack, newUser, testDeps, type TestDeps } from "./helpers";

const day = (d: Date | string) => new Date(d).toISOString().slice(0, 10);
const desk = (deps: TestDeps, path: string, body?: object) =>
  couponDesk(deps.db, new Request("https://coupons" + path, body && { method: "POST", body: JSON.stringify(body) }));
const make = async (deps: TestDeps, months: number) => ((await (await desk(deps, "/create", { months, count: 1 })).json()) as { codes: string[] }).codes[0];
const redeem = (deps: TestDeps, token: string, code: unknown) => call(deps, "/billing/redeem", { token, method: "POST", body: { code } });
const account = async (deps: TestDeps, org: string) => (await deps.db.one("SELECT * FROM billing_accounts WHERE org_id = $1", [org]))!;

async function setup(at = "2027-01-15T12:00:00Z") {
  let now = new Date(at);
  const paystack = new FakePaystack();
  const deps = await testDeps({}, paystack);
  deps.now = () => now;
  const user = await newUser(deps, "coupon");
  return { deps, user, paystack, travel: (to: string) => { now = new Date(to); } };
}

test("a coupon gives Team without a card, works once, and ends without a bill", async () => {
  const { deps, user, travel } = await setup();
  const code = await make(deps, 3);
  expect(code).toMatch(/^ENVI-[A-HJ-KMNP-Z2-9]{4}-[A-HJ-KMNP-Z2-9]{4}-[A-HJ-KMNP-Z2-9]{4}$/);

  const used = await redeem(deps, user.token, " " + code.toLowerCase().replaceAll("-", " "));
  expect([used.status, used.json.months, day(used.json.until)]).toEqual([200, 3, "2027-04-15"]);
  expect((await call(deps, "/billing", { token: user.token })).json.account).toMatchObject({ plan: "team", subscription_status: "active", cancel_at_period_end: true, card_saved: false });

  const someoneElse = await newUser(deps, "late");
  for (const who of [user, someoneElse]) expect((await redeem(deps, who.token, code)).status).toBe(400);

  travel("2027-04-14T12:00:00Z");
  await billingPass(deps);
  expect((await account(deps, user.orgId)).plan).toBe("team");
  travel("2027-04-15T12:00:00Z");
  await billingPass(deps);
  expect(await account(deps, user.orgId)).toMatchObject({ plan: "free", subscription_status: "", cancel_at_period_end: false, current_period_end: null });
  expect(await listInvoices(deps.db, user.orgId)).toHaveLength(0);
});

test("two people using one code at the same moment: one gets it", async () => {
  const { deps, user } = await setup();
  const other = await newUser(deps, "other");
  const code = await make(deps, 1);
  const replies = await Promise.all([redeem(deps, user.token, code), redeem(deps, other.token, code)]);
  expect(replies.map((r) => r.status).sort()).toEqual([200, 400]);
});

test("a second coupon adds to the first", async () => {
  const { deps, user } = await setup("2027-01-31T12:00:00Z");
  await redeem(deps, user.token, await make(deps, 1));
  expect(day((await account(deps, user.orgId)).current_period_end)).toBe("2027-02-28");
  await redeem(deps, user.token, await make(deps, 5));
  expect(day((await account(deps, user.orgId)).current_period_end)).toBe("2027-07-28");
});

test("a coupon follows a free trial, and its unpaid invoice is dropped", async () => {
  const { deps, user, travel } = await setup();
  await call(deps, "/billing/team", { token: user.token, method: "POST" });
  await redeem(deps, user.token, await make(deps, 2));
  expect(await account(deps, user.orgId)).toMatchObject({ subscription_status: "active", trial_ends_at: null, cancel_at_period_end: true });
  expect(day((await account(deps, user.orgId)).current_period_end)).toBe("2027-04-15");

  const late = await newUser(deps, "late");
  await call(deps, "/billing/team", { token: late.token, method: "POST" });
  travel("2027-03-01T12:00:00Z");
  await billingPass(deps);
  const [open] = (await listInvoices(deps.db, late.orgId)).filter((i) => i.status === "open");
  await redeem(deps, late.token, await make(deps, 1));
  expect(day((await account(deps, late.orgId)).current_period_end)).toBe("2027-04-01");
  expect((await call(deps, "/billing", { token: late.token })).json.next_invoice).toBeNull();

  // Its checkout page was still open, and they paid there: they get that month too, once.
  await markInvoicePaidByReference(deps.db, "invoice-" + open.id, deps.now());
  await markInvoicePaidByReference(deps.db, "invoice-" + open.id, deps.now());
  expect(day((await account(deps, late.orgId)).current_period_end)).toBe("2027-05-01");
});

test("someone who pays by card gets the months free, then renews as before", async () => {
  const { deps, user } = await setup();
  await deps.db.exec(
    `INSERT INTO billing_accounts (org_id, plan, subscription_status, card_saved, current_period_end) VALUES ($1, 'team', 'active', true, '2027-02-01T00:00:00Z')
     ON CONFLICT (org_id) DO UPDATE SET plan = 'team', subscription_status = 'active', card_saved = true, current_period_end = excluded.current_period_end`, [user.orgId]);
  await redeem(deps, user.token, await make(deps, 2));
  expect(await account(deps, user.orgId)).toMatchObject({ plan: "team", card_saved: true, cancel_at_period_end: false });
  expect(day((await account(deps, user.orgId)).current_period_end)).toBe("2027-04-01");
});

test("wrong codes are refused, and guessing is stopped", async () => {
  const { deps, user } = await setup();
  for (const code of ["", "ENVI-AAAA", null, { a: 1 }, "ENVI-AAAA-AAAA-AAAA", "' OR 1=1 --"]) {
    expect((await redeem(deps, user.token, code)).status).toBe(400);
  }
  for (let i = 0; i < 4; i++) await redeem(deps, user.token, "ENVI-AAAA-AAAA-AAAA");
  expect((await redeem(deps, user.token, await make(deps, 1))).status).toBe(429);
  expect((await call(deps, "/billing/redeem", { method: "POST", body: { code: "x" } })).status).toBe(401);
  expect((await account(deps, user.orgId))?.plan ?? "free").toBe("free");
});

test("the admin desk makes 1 to 5 months, notes who it was sent to, and cancels only unused codes", async () => {
  const { deps, user } = await setup();
  for (const bad of [{ months: 6, count: 1 }, { months: 0, count: 1 }, { months: 1.5, count: 1 }, { months: "2", count: 1 }, { months: 1, count: 51 }, {}]) {
    expect((await desk(deps, "/create", bad)).status).toBe(400);
  }
  const { codes } = (await (await desk(deps, "/create", { months: 2, count: 3 })).json()) as { codes: string[] };
  expect(new Set(codes).size).toBe(3);
  const rows = async () => ((await (await desk(deps, "/")).json()) as any[]).filter((r) => codes.includes(r.code));
  const [a, b] = await rows();
  const answer = async (path: string, body: object) => (await (await desk(deps, path, body)).json()) as { ok: boolean };
  expect((await answer("/sent", { id: a.id, email: "winner@example.com" })).ok).toBe(true);
  expect((await rows()).find((r) => r.id === a.id).sent_to).toBe("winner@example.com");

  expect((await answer("/cancel", { id: b.id })).ok).toBe(true);
  expect((await redeem(deps, user.token, b.code)).status).toBe(400);
  expect((await redeem(deps, user.token, a.code)).status).toBe(200);
  expect((await answer("/cancel", { id: a.id })).ok).toBe(false);
  const used = (await rows()).find((r) => r.id === a.id);
  expect(used.redeemed_at).not.toBeNull();
  expect(JSON.stringify(used)).not.toContain(user.orgId); // used, but not by whom
});
