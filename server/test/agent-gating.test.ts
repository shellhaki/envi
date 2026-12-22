import { describe, expect, test } from "bun:test";
import { call, FakePaystack, newUser, testDeps, type TestDeps } from "./helpers";

// Hosted Envi: billing on, so the free plan's 3 agents are enforced.
const hosted = () => testDeps({}, new FakePaystack());

type User = Awaited<ReturnType<typeof newUser>>;

const create = (deps: TestDeps, user: User, name: string) =>
  call(deps, "/agents", { method: "POST", token: user.token, body: { action: "create", org: user.orgId, name } });

const manage = (deps: TestDeps, user: User, action: string, agent: string) =>
  call(deps, "/agents", { method: "POST", token: user.token, body: { action, org: user.orgId, agent } });

async function fill(deps: TestDeps, user: User, count: number, prefix = "agent") {
  const made = [];
  for (let i = 1; i <= count; i++) {
    const reply = await create(deps, user, `${prefix}-${i}`);
    expect(reply.status).toBe(201);
    made.push(reply.json as { id: string; key: string });
  }
  return made;
}

const stored = async (deps: TestDeps, orgId: string) =>
  (await deps.db.one("SELECT count(*)::int AS n FROM agents WHERE org_id=$1 AND state<>'revoked'", [orgId]))!.n;

const orgUsage = async (deps: TestDeps, user: User) => {
  const reply = await call(deps, "/agents", { token: user.token });
  expect(reply.status).toBe(200);
  return reply.json.orgs.find((o: { id: string }) => o.id === user.orgId);
};

async function setBilling(
  deps: TestDeps,
  orgId: string,
  plan: string,
  status = "",
  cardSaved = false,
  endsAt: Date | null = null,
) {
  await deps.db.exec(
    `INSERT INTO billing_accounts (org_id, plan, subscription_status, card_saved, current_period_end, trial_ends_at)
     VALUES ($1,$2,$3,$4,$5,$5)
     ON CONFLICT (org_id) DO UPDATE SET plan=$2, subscription_status=$3, card_saved=$4,
       current_period_end=$5, trial_ends_at=$5`,
    [orgId, plan, status, cardSaved, endsAt],
  );
}

const inDays = (days: number) => new Date(Date.now() + days * 86400000);

describe("agent gating", () => {
  test("free plan allows 3 agents and refuses the 4th with payment_required, storing nothing", async () => {
    const deps = await hosted();
    const owner = await newUser(deps);
    await fill(deps, owner, 3);

    const fourth = await create(deps, owner, "agent-4");
    expect(fourth.status).toBe(402);
    expect(fourth.json).toEqual({
      code: "payment_required",
      plan: "free",
      error: "the free plan includes 3 agents; upgrade to Team for unlimited agents",
    });
    expect(await stored(deps, owner.orgId)).toBe(3);
    const usage = await orgUsage(deps, owner);
    expect(usage.agent_limit).toBe(3);
    expect(usage.agents_used).toBe(3);

    // Invalid input is still a 400 at the limit, and stores nothing.
    expect((await create(deps, owner, "")).status).toBe(400);
    expect(await stored(deps, owner.orgId)).toBe(3);
  });

  test("anonymous and other-org callers cannot create agents", async () => {
    const deps = await hosted();
    const owner = await newUser(deps);
    const stranger = await newUser(deps);
    await fill(deps, owner, 3);

    expect((await call(deps, "/agents", { method: "POST", body: { action: "create", org: owner.orgId, name: "anon" } })).status).toBe(401);
    expect(
      (await call(deps, "/agents", { method: "POST", token: stranger.token, body: { action: "create", org: owner.orgId, name: "theirs" } })).status,
    ).toBe(403);
    expect(await stored(deps, owner.orgId)).toBe(3);

    // The other organization's own limit is untouched by this org's agents.
    await fill(deps, stranger, 3);
    expect((await create(deps, stranger, "agent-4")).status).toBe(402);
  });

  test("Team active, trialing and past_due are unlimited; an ended Team period is not", async () => {
    const deps = await hosted();
    for (const status of ["active", "trialing", "past_due"]) {
      const owner = await newUser(deps);
      await setBilling(deps, owner.orgId, "team", status, true, inDays(30));
      await fill(deps, owner, 5, status);
      expect((await orgUsage(deps, owner)).agent_limit).toBeNull();
    }

    const lapsed = await newUser(deps);
    await setBilling(deps, lapsed.orgId, "team", "active", true, inDays(-1));
    await fill(deps, lapsed, 3);
    expect((await create(deps, lapsed, "agent-4")).status).toBe(402);
  });

  test("pay as you go with a saved card is unlimited; without one the free limit applies", async () => {
    const deps = await hosted();
    const paid = await newUser(deps);
    await setBilling(deps, paid.orgId, "payg", "", true);
    await fill(deps, paid, 5);
    expect((await orgUsage(deps, paid)).agent_limit).toBeNull();

    const noCard = await newUser(deps);
    await setBilling(deps, noCard.orgId, "payg", "", false);
    await fill(deps, noCard, 3);
    const refused = await create(deps, noCard, "agent-4");
    expect(refused.status).toBe(402);
    expect(refused.json.code).toBe("payment_required");
    expect(refused.json.plan).toBe("payg");
    expect(refused.json.error).toContain("saved card");
    expect(await stored(deps, noCard.orgId)).toBe(3);
  });

  test("self-hosted (billing off) is unlimited and reports no limit", async () => {
    const deps = await testDeps(); // paystack null
    const owner = await newUser(deps);
    await fill(deps, owner, 5);
    const usage = await orgUsage(deps, owner);
    expect(usage.agent_limit).toBeNull();
    expect(usage.agents_used).toBe(5);
  });

  test("revoking or deleting frees a slot; suspending does not", async () => {
    const deps = await hosted();
    const owner = await newUser(deps);
    const [first, second] = await fill(deps, owner, 3);

    expect((await manage(deps, owner, "suspend", first.id)).status).toBe(200);
    expect((await create(deps, owner, "agent-4")).status).toBe(402);
    expect((await manage(deps, owner, "resume", first.id)).status).toBe(200);

    expect((await manage(deps, owner, "revoke", first.id)).status).toBe(200);
    expect((await orgUsage(deps, owner)).agents_used).toBe(2);
    await fill(deps, owner, 1, "replacement");
    expect((await create(deps, owner, "agent-5")).status).toBe(402);

    expect((await manage(deps, owner, "delete_agent", second.id)).status).toBe(200);
    await fill(deps, owner, 1, "after-delete");
    expect(await stored(deps, owner.orgId)).toBe(3);
  });

  test("existing orgs over the limit keep working; only new creation is blocked", async () => {
    const deps = await hosted();
    const owner = await newUser(deps);
    await setBilling(deps, owner.orgId, "team", "active", true, inDays(30));
    const agents = await fill(deps, owner, 5);
    await setBilling(deps, owner.orgId, "free");

    const usage = await orgUsage(deps, owner);
    expect(usage.agent_limit).toBe(3);
    expect(usage.agents_used).toBe(5);
    const list = await call(deps, "/agents", { token: owner.token });
    expect(list.json.agents.filter((a: { org_id: string }) => a.org_id === owner.orgId)).toHaveLength(5);

    // An existing agent still authenticates, and rotation still works.
    const whoami = await call(deps, "/agent/whoami", { method: "POST", token: agents[4].key, body: {} });
    expect(whoami.status).toBe(200);
    expect((await manage(deps, owner, "rotate", agents[0].id)).status).toBe(201);

    expect((await create(deps, owner, "agent-6")).status).toBe(402);
    expect(await stored(deps, owner.orgId)).toBe(5);
  });

  test("concurrent creates at the limit cannot both pass", async () => {
    const deps = await hosted();
    const owner = await newUser(deps);
    await fill(deps, owner, 2);

    const replies = await Promise.all([create(deps, owner, "race-a"), create(deps, owner, "race-b")]);
    expect(replies.map((r) => r.status).sort()).toEqual([201, 402]);
    expect(await stored(deps, owner.orgId)).toBe(3);
  });
});
