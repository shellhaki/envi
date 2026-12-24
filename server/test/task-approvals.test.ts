import { expect, test } from "bun:test";
import { call, newProject, newUser, testDeps } from "./helpers";
import { newKeyPair } from "../src/envelope";

const fp = (ch: string) => ch.repeat(64);

test("approved task is bound to its fingerprint: change blocks, deny is remembered, allow once is single-use", async () => {
  const deps = await testDeps(),
    owner = await newUser(deps),
    other = await newUser(deps);
  const { project, env } = await newProject(deps, owner);
  const admin = (action: string, body: object) =>
    call(deps, "/agents", { token: owner.token, method: "POST", body: { org: owner.orgId, action, ...body } });
  const { key: token } = (await admin("create", {
    name: "nikka",
    projects: [{ project: project.ID, runtime: true }],
  })).json;
  const tool = (action: string, body: object = {}) =>
    call(deps, "/agent/" + action, { token, method: "POST", body });
  const recipient = Buffer.from(newKeyPair().publicKey).toString("base64");
  const base = { environment: env.ID, recipient };
  await tool("placeholders", { ...base, keys: [{ name: "MAIL_KEY" }, { name: "DB_URL" }, { name: "OPT_KEY", optional: true }] });
  const route = "/environments/" + env.ID + "/placeholders";
  const rows = (await call(deps, route, { token: owner.token })).json;
  for (const row of rows)
    expect((await call(deps, route, {
      token: owner.token, method: "POST",
      body: { id: row.id, value: "fixture-" + row.key_name },
    })).status).toBe(200);

  const task = (fingerprint: string, changed_files: string[] = []) => ({
    ...base,
    task: { name: "dev", argv: ["npm", "run", "dev"], description: "Start the dev server", fingerprint, changed_files },
  });
  const approvals = "/environments/" + env.ID + "/task-approvals";
  const pending = async () => (await call(deps, approvals, { token: owner.token })).json;
  const decide = (id: string, decision: string) =>
    call(deps, approvals, { token: owner.token, method: "POST", body: { id, decision } });

  // No task fingerprint, no secrets: the old name-only path is closed.
  expect((await tool("runtime", base)).status).toBe(403);

  // First run of a new task asks, grouping every secret into one request.
  const first = await tool("runtime", task(fp("a")));
  expect(first.status).toBe(403);
  expect(first.json.approval).toMatchObject({ status: "pending", reason: "new" });
  expect((await call(deps, approvals, { token: other.token })).status).toBe(403);
  let list = await pending();
  expect(list.pending).toHaveLength(1);
  expect(list.pending[0]).toMatchObject({
    agent: "nikka", task_name: "dev", command: "npm run dev",
    secret_names: ["DB_URL", "MAIL_KEY", "OPT_KEY"], reason: "new", description: "Start the dev server",
  });
  // The request lands in the bell, not only in the project.
  const bell = (await call(deps, "/me/notifications", { token: owner.token })).json;
  expect(bell.unread).toBeGreaterThan(0);
  expect(bell.notifications.some((n: any) => n.kind === "task_approval" && n.body === "Start the dev server")).toBe(true);
  expect(bell.notifications.some((n: any) => n.kind === "secret_request")).toBe(true);
  expect((await call(deps, "/me/notifications/read", { token: owner.token, method: "POST", body: {} })).status).toBe(204);
  expect((await call(deps, "/me/notifications", { token: owner.token })).json.unread).toBe(0);
  expect(deps.mailer.sent.some((m) => m.to === owner.email && m.subject.includes("nikka"))).toBe(true);

  // Asking again while pending does not create a second request.
  expect((await tool("runtime", task(fp("a")))).status).toBe(403);
  expect((await pending()).pending).toHaveLength(1);

  // Always allow stores the fingerprint; the same code then runs with no prompt.
  expect((await decide(list.pending[0].id, "always")).status).toBe(200);
  expect((await tool("runtime", task(fp("a")))).json.boxes).toHaveLength(3);
  expect((await tool("runtime", task(fp("a")))).status).toBe(200);
  list = await pending();
  expect(list.pending).toHaveLength(0);
  expect(list.allowed).toHaveLength(1);
  expect(list.allowed[0]).toMatchObject({ task_name: "dev", fingerprint: fp("a") });

  // Editing what the approved command runs (package.json or source) blocks it.
  const changed = await tool("runtime", task(fp("b"), ["package.json", "src/index.js"]));
  expect(changed.status).toBe(403);
  expect(changed.json.approval).toMatchObject({ status: "pending", reason: "changed" });
  list = await pending();
  expect(list.pending[0].changed_files).toEqual(["package.json", "src/index.js"]);

  // Deny is remembered for that fingerprint: no new card, no spam.
  expect((await decide(list.pending[0].id, "deny")).status).toBe(200);
  const denied = await tool("runtime", task(fp("b")));
  expect(denied.status).toBe(403);
  expect(denied.json.approval.status).toBe("denied");
  expect((await pending()).pending).toHaveLength(0);

  // Allow once runs exactly once.
  expect((await tool("runtime", task(fp("c")))).status).toBe(403);
  list = await pending();
  expect((await decide(list.pending[0].id, "once")).status).toBe(200);
  expect((await tool("runtime", task(fp("c")))).status).toBe(200);
  expect((await tool("runtime", task(fp("c")))).status).toBe(403);

  // Production asks every run, even for an allowlisted fingerprint.
  await deps.db.exec("UPDATE environments SET is_production=true WHERE id=$1", [env.ID]);
  await deps.db.exec("UPDATE agent_connections SET production=true");
  const prod = await tool("runtime", task(fp("a")));
  expect(prod.status).toBe(403);
  expect(prod.json.approval.reason).toBe("production");
  expect((await decide(prod.json.approval.id, "always")).status).toBe(400);
  const sid = crypto.randomUUID();
  const managed = (action: string, body: object = {}) => call(deps, "/agent/" + action, {
    token, method:"POST", body, headers: {"X-Envi-Session":sid},
  });
  expect((await managed("whoami")).status).toBe(200);
  const scoped = await managed("runtime", task(fp("f")));
  expect((await decide(scoped.json.approval.id,"once")).status).toBe(200);
  expect((await tool("runtime",task(fp("f")))).status).toBe(403);
  expect((await managed("runtime",task(fp("f")))).status).toBe(200);

  // Revoking the allowlist entry makes the original fingerprint ask again.
  await deps.db.exec("UPDATE environments SET is_production=false WHERE id=$1", [env.ID]);
  list = await pending();
  const revoke = await call(deps, approvals, {
    token: owner.token, method: "POST",
    body: { id: list.allowed[0].id, decision: "revoke" },
  });
  expect(revoke.status).toBe(200);
  expect((await tool("runtime", task(fp("a")))).status).toBe(403);
});
