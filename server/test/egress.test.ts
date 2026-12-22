import { expect, test } from "bun:test";
import { call, newProject, newUser, testDeps } from "./helpers";
import { newKeyPair } from "../src/envelope";

const fp = "a".repeat(64);

test("egress allowlist: new destination cards, deny remembered, blocked receipt recorded", async () => {
  const deps = await testDeps(), owner = await newUser(deps), other = await newUser(deps);
  const { project, env } = await newProject(deps, owner);
  const admin = (action: string, body: object) =>
    call(deps, "/agents", { token: owner.token, method: "POST", body: { org: owner.orgId, action, ...body } });
  const { key: token } = (await admin("create", {
    name: "nikka", projects: [{ project: project.ID, runtime: true }],
  })).json;
  const tool = (action: string, body: object = {}) =>
    call(deps, "/agent/" + action, { token, method: "POST", body });
  const recipient = Buffer.from(newKeyPair().publicKey).toString("base64");
  const base = { environment: env.ID, recipient };
  await tool("placeholders", { ...base, keys: [{ name: "MAIL_KEY" }] });
  const route = "/environments/" + env.ID + "/placeholders";
  const rows = (await call(deps, route, { token: owner.token })).json;
  expect((await call(deps, route, {
    token: owner.token, method: "POST",
    body: { id: rows[0].id, value: "fixture-secret-value", runtime: true },
  })).status).toBe(200);

  const task = (egress: string[]) => ({
    ...base,
    task: { name: "dev", argv: ["npm", "run", "dev"], fingerprint: fp, changed_files: [], egress },
  });
  const approvals = "/environments/" + env.ID + "/task-approvals";
  const list = async () => (await call(deps, approvals, { token: owner.token })).json;
  const decide = (id: string, decision: string) =>
    call(deps, approvals, { token: owner.token, method: "POST", body: { id, decision } });

  // Invalid destinations are rejected and store nothing.
  expect((await tool("runtime", task(["https://evil.com/path"]))).status).toBe(400);
  expect((await list()).pending).toHaveLength(0);

  // First run declares destinations on the card.
  expect((await tool("runtime", task(["api.stripe.com:443"]))).status).toBe(403);
  let state = await list();
  expect(state.pending[0]).toMatchObject({ egress_hosts: ["api.stripe.com:443"] });
  expect(JSON.stringify(state)).not.toContain("fixture-secret-value");
  expect((await decide(state.pending[0].id, "always")).status).toBe(200);

  // Approved destination runs and returns the egress policy to the wrapper.
  const ok = await tool("runtime", task(["api.stripe.com:443"]));
  expect(ok.status).toBe(200);
  expect(ok.json.egress.hosts).toEqual(["api.stripe.com:443"]);

  // A new destination under the same fingerprint cards again.
  const blocked = await tool("runtime", task(["api.stripe.com:443", "evil.example.com:443"]));
  expect(blocked.status).toBe(403);
  expect(blocked.json.approval).toMatchObject({ status: "pending", reason: "new_destination" });
  state = await list();
  expect(state.pending[0].egress_hosts).toContain("evil.example.com:443");
  expect((await decide(state.pending[0].id, "deny")).status).toBe(200);
  const denied = await tool("runtime", task(["api.stripe.com:443", "evil.example.com:443"]));
  expect(denied.json.approval.status).toBe("denied");

  // Wrapper reports a blocked attempt; receipt is visible, names only.
  expect((await tool("egress_receipt", {
    environment: env.ID, task_name: "dev", host: "evil.example.com", port: 443, outcome: "blocked",
  })).status).toBe(200);
  state = await list();
  expect(state.egress_receipts[0]).toMatchObject({
    agent: "nikka", task_name: "dev", host: "evil.example.com", port: 443, outcome: "blocked",
  });
  expect(JSON.stringify(state)).not.toContain("fixture-secret-value");
  expect((await call(deps, approvals, { token: other.token })).status).toBe(403);

  // Production asks even with approved egress.
  await deps.db.exec("UPDATE environments SET is_production=true WHERE id=$1", [env.ID]);
  await deps.db.exec("UPDATE agent_connections SET production=true");
  const prod = await tool("runtime", task(["api.stripe.com:443"]));
  expect(prod.status).toBe(403);
  expect(prod.json.approval.reason).toBe("production");
});
