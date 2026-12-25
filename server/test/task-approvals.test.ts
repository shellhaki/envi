import { expect, test } from "bun:test";
import { call, newProject, newUser, testDeps } from "./helpers";
import { ml_kem768_x25519 as xwing } from "@noble/post-quantum/hybrid.js";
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

  // An older CLI sends no description. It is told to update, even for an allowed command.
  const old = await tool("runtime", { ...base, task: { ...task(fp("a")).task, description: undefined } });
  expect([old.status, old.json.code]).toEqual([400, "cli_outdated"]);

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
  // The request waits in the bell for its manager, and for nobody else.
  const bell = async (who = owner) => { const r = await call(deps, "/me/approvals", { token: who.token }); if (r.status !== 200) throw new Error(r.text); return r.json; };
  expect((await bell()).commands).toMatchObject([{ id: list.pending[0].id, agent: "nikka", command: "npm run dev",
    description: "Start the dev server", environment_id: env.ID, project: project.Name }]);
  expect((await bell(other)).commands).toEqual([]);
  // Someone who manages only this project sees it too, though they can't open the Agents page.
  await deps.db.exec(
    "INSERT INTO access_grants(subject_user_id,project_id,permission) VALUES($1,$2,'manage')",
    [other.userId, project.ID]);
  expect((await bell(other)).commands).toHaveLength(1);
  await deps.db.exec("DELETE FROM access_grants WHERE subject_user_id=$1", [other.userId]);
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

  // An always-allowed command stays allowed after a restart. Only its secrets need unlocking for the new session.
  const restarted = { ...task(fp("a")), recipient: Buffer.from(newKeyPair().publicKey).toString("base64") };
  const locked = await tool("runtime", restarted);
  expect(locked.json.approval).toMatchObject({ status: "pending", reason: "unlock" });
  expect((await decide(locked.json.approval.id, "once")).status).toBe(200);
  expect((await tool("runtime", restarted)).json.boxes).toHaveLength(3);
  expect((await tool("runtime", restarted)).status).toBe(200);
  expect((await pending()).pending).toHaveLength(0);
  // The same for a post-quantum key, which today's CLI makes afresh each time it starts. One unlock is enough.
  const upgraded = { ...task(fp("a")), recipient: Buffer.from(xwing.keygen().publicKey).toString("base64") };
  const sealedAway = await tool("runtime", upgraded);
  expect(sealedAway.json.approval).toMatchObject({ status: "pending", reason: "unlock" });
  expect((await decide(sealedAway.json.approval.id, "once")).status).toBe(200);
  expect((await tool("runtime", upgraded)).json.boxes).toHaveLength(3);
  expect((await pending()).pending).toHaveLength(0);
  // A key that nothing can be sealed to is refused, instead of asking a person again and again.
  expect((await tool("runtime", { ...task(fp("a")), recipient: "AAAA" })).status).toBe(400);
  // Taking back "always allow" also stops an unlock that is still waiting.
  const later = await tool("runtime", task(fp("a")));
  await deps.db.exec("UPDATE agent_task_approvals SET fingerprint=$1", [fp("9")]);
  expect((await decide(later.json.approval.id, "once")).status).toBe(409);
  await deps.db.exec("UPDATE agent_task_approvals SET fingerprint=$1", [fp("a")]);
  expect((await decide(later.json.approval.id, "once")).status).toBe(200);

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
