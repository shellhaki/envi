import { expect, test } from "bun:test";
import { call, newProject, newUser, testDeps } from "./helpers";
import { newKeyPair, open } from "../src/envelope";
import { secretBound } from "../src/services/keys";


// approveTask answers the pending card a runtime attempt filed, always-allow.
async function approveTask(deps: any, token: string, env: string) {
  const route = "/environments/" + env + "/task-approvals";
  const list = (await call(deps, route, { token })).json;
  for (const request of list.pending)
    await call(deps, route, { token, method: "POST", body: { id: request.id, decision: "always" } });
}
const taskBody = { name: "dev", argv: ["npm", "run", "dev"], fingerprint: "a".repeat(64), changed_files: [] };

test("project setup leaves values missing until a human fills them and binds task access to a session", async () => {
  const deps = await testDeps(),
    owner = await newUser(deps),
    other = await newUser(deps);
  const { project, env } = await newProject(deps, owner);
  const admin = (action: string, body: object) =>
    call(deps, "/agents", {
      token: owner.token,
      method: "POST",
      body: { org: owner.orgId, action, ...body },
    });
  const { id: agent, key: token } = (
    await admin("create", { name: "waitlist" })
  ).json;
  const tool = (action: string, body: object = {}) =>
    call(deps, "/agent/" + action, { token, method: "POST", body });
  expect(
    (
      await admin("connect", {
        agent,
        project: project.ID,
        create_env: true,
        runtime: true,
      })
    ).status,
  ).toBe(200);
  const connection = (await tool("connections")).json.projects[0].id;
  expect((await tool("environment", { connection, name: "prod" })).status).toBe(
    409,
  );
  const created = await tool("environment", { connection, name: "dev" });
  expect(created.status).toBe(201);
  const environment = created.json.id;
  const pair = newKeyPair(),
    recipient = Buffer.from(pair.publicKey).toString("base64");
  const input = {
    environment,
    recipient,
    task: taskBody,
    keys: [{ name: "MAIL_KEY", description: "Send confirmation mail" }],
  };
  const route = "/environments/" + environment + "/placeholders";
  expect((await tool("placeholders", input)).json.ready).toBe(false);
  expect((await tool("placeholders", input)).json.keys).toHaveLength(1);
  expect((await tool("runtime", input)).status).toBe(403);
  expect((await call(deps, route, { token: other.token })).status).toBe(403);
  const rows = (await call(deps, route, { token: owner.token })).json;
  expect(rows).toHaveLength(1);
  const replacement = Buffer.from(newKeyPair().publicKey).toString("base64");
  await tool("placeholders", { ...input, recipient: replacement });
  expect(
    (
      await call(deps, route, {
        token: owner.token,
        method: "POST",
        body: { id: rows[0].id, value: "stale", runtime: true },
      })
    ).status,
  ).toBe(403);
  await tool("placeholders", input);
  rows[0] = (await call(deps, route, { token: owner.token })).json[0];
  const body = { id: rows[0].id, value: "fixture-marker", runtime: true };
  expect(
    (await call(deps, route, { token: owner.token, method: "POST", body }))
      .status,
  ).toBe(200);
  expect(
    (await call(deps, route, { token: owner.token, method: "POST", body }))
      .status,
  ).toBe(409);
  expect((await tool("readiness", input)).json.ready).toBe(true);
  expect((await tool("runtime", input)).status).toBe(403); // task card first
  await approveTask(deps, owner.token, environment);
  const out = await tool("runtime", input);
  expect(out.text).not.toContain("fixture-marker");
  expect(
    new TextDecoder().decode(
      await open(
        pair.privateKey,
        Buffer.from(out.json.boxes[0].box, "base64"),
        secretBound(environment, "MAIL_KEY"),
      ),
    ),
  ).toBe("fixture-marker");
  expect(
    (await tool("runtime", { ...input, recipient: "different" })).status,
  ).toBe(403);
  expect(
    (
      await call(deps, "/environments/" + environment + "/secrets", {
        method: "PUT",
        token: owner.token,
        body: { MAIL_KEY: "changed" },
      })
    ).status,
  ).toBe(204);
  expect((await tool("runtime", input)).status).toBe(403);
  const permissions = { agent, connection, production: false, create_env: false, runtime: false };
  const freshApproval = { id: rows[0].id, existing: true, runtime: true };
  expect((await call(deps, route, { token: owner.token, method: "POST", body: freshApproval })).status).toBe(200);
  expect((await tool("runtime", input)).status).toBe(200);
  expect((await admin("edit_connection", permissions)).status).toBe(200);
  expect((await tool("connections")).json.projects[0]).toMatchObject({ id: connection, runtime: false, create_env: false });
  expect((await tool("runtime", input)).status).toBe(403);
  expect((await admin("edit_connection", { ...permissions, runtime: true })).status).toBe(200);
  expect((await tool("runtime", input)).status).toBe(403);
  const retained = (await call(deps, route, { token: owner.token })).json;
  expect(retained[0]).toMatchObject({ id: rows[0].id, filled: true, authorized: false });
  expect((await admin("edit_agent", { agent, name: "new name" })).status).toBe(200);
  expect((await tool("whoami")).json.agent.name).toBe("new name");
  expect((await admin("disconnect", { agent, connection })).status).toBe(200);
  expect(
    (await tool("placeholders", { ...input, environment: env.ID })).status,
  ).toBe(403);
  expect((await admin("delete_agent", { agent })).status).toBe(200);
  expect((await tool("whoami")).status).toBe(403);
  expect(await deps.db.one("SELECT id FROM agents WHERE id=$1", [agent])).toBeUndefined();
  expect(await deps.db.one("SELECT id FROM secrets WHERE environment_id=$1 AND key_name='MAIL_KEY'", [environment])).toBeDefined();
});

test("agent creation grants only the selected workspace projects atomically", async () => {
  const deps = await testDeps();
  const owner = await newUser(deps);
  const first = await newProject(deps, owner, "shop");
  const second = await newProject(deps, owner, "mail");
  await newProject(deps, owner, "private");
  const foreign = await newProject(deps, await newUser(deps));
  const create = (projects: unknown[]) => call(deps, "/agents", {
    method: "POST", token: owner.token,
    body: { action: "create", org: owner.orgId, name: "builder", projects },
  });
  const shop = { project: first.project.ID, create_env: true };
  expect((await create([shop, { project: foreign.project.ID }])).status).toBe(400);
  expect((await create([shop, shop])).status).toBe(400);
  expect((await create([{ ...shop, runtime: "true" }])).status).toBe(400);
  const result = await create([shop, { project: second.project.ID, runtime: true, production: true }]);
  expect(result.status).toBe(201);
  const { json } = await call(deps, "/agent/connections", {
    method: "POST", token: result.json.key, body: {},
  });
  expect(json.projects).toHaveLength(2);
  expect(json.projects).toContainEqual({ id: expect.any(String), name: "shop", create_env: true, runtime: false, production: false });
  expect(json.projects).toContainEqual({ id: expect.any(String), name: "mail", create_env: false, runtime: true, production: true });
});

test("optional requests stay visible without blocking approved tasks", async () => {
  const deps = await testDeps();
  const owner = await newUser(deps);
  const { project, env } = await newProject(deps, owner);
  const { key } = (await call(deps, "/agents", {
    token: owner.token, method: "POST",
    body: { action: "create", org: owner.orgId, name: "optional",
      projects: [{ project: project.ID, runtime: true }] },
  })).json;
  const recipient = Buffer.from(newKeyPair().publicKey).toString("base64");
  const tool = (action: string, keys?: object[]) =>
    call(deps, "/agent/" + action, { token: key, method: "POST",
      body: { environment: env.ID, recipient, keys, task: taskBody } });
  const route = "/environments/" + env.ID + "/placeholders";
  const optional = { name: "ANALYTICS_KEY", optional: true };
  const guide = { description: "Tracks signups", how_to_get: "Ask the workspace owner" };
  expect((await tool("placeholders", [{ ...optional, how_to_get: "x".repeat(481) }])).status).toBe(400);
  await tool("placeholders", [{ ...optional, ...guide }]);
  expect((await tool("placeholders", [{ ...optional, optional: "true" }])).status).toBe(400);
  expect((await tool("placeholders", [optional])).json.ready).toBe(true);
  expect((await tool("runtime")).json.boxes).toEqual([]);
  const mixed = await tool("placeholders", [{ name: "MAIL_KEY" }]);
  expect(mixed.json.ready).toBe(false);
  expect(mixed.json.keys[0]).toMatchObject(optional);
  expect(mixed.json.keys[1].optional).toBe(false);
  expect((await tool("runtime")).status).toBe(403);
  const dashboard = await call(deps, "/agents", { token: owner.token });
  expect(dashboard.json.connections[0].missing).toBe(1);
  const rows = (await call(deps, route, { token: owner.token })).json;
  expect(rows[1]).toMatchObject({ ...guide, optional: true });
  const save = (body: object) => call(deps, route, { token: owner.token, method: "POST", body });
  const preference = (enabled: boolean) => call(deps, "/me/agent-tasks", {
    token: owner.token, method: "PUT", body: { enabled },
  });
  expect((await call(deps, "/me", { token: owner.token })).json.AutoApproveAgentTasks).toBe(true);
  expect((await save({ id: rows[0].id, value: "mail", runtime: "default" })).status).toBe(200);
  expect((await tool("readiness")).json.ready).toBe(true);
  expect((await tool("runtime")).status).toBe(403); // task card first
  await approveTask(deps, owner.token, env.ID);
  expect((await tool("runtime")).json.boxes).toHaveLength(1);
  expect((await preference(false)).status).toBe(204);
  expect((await save({ id: rows[1].id, value: "analytics", runtime: "default" })).status).toBe(200);
  expect((await tool("runtime")).json.boxes).toHaveLength(1);
  expect((await preference(true)).status).toBe(204);
  await tool("placeholders", [{ ...optional, optional: false }]);
  expect((await tool("runtime")).status).toBe(403);
  await tool("placeholders", [optional]);
  expect((await save({ id: rows[1].id, existing: true, runtime: true })).status).toBe(200);
  expect((await tool("runtime")).status).toBe(403); // new secret on the task
  await approveTask(deps, owner.token, env.ID);
  expect((await tool("runtime")).json.boxes).toHaveLength(2);
});

test("Overview and Secrets can read requests before migrations 038 and 039", async () => {
  const deps = await testDeps();
  const owner = await newUser(deps);
  const { project, env } = await newProject(deps, owner);
  const { key } = (await call(deps, "/agents", {
    token: owner.token, method: "POST",
    body: { action: "create", org: owner.orgId, name: "rollout", projects: [{ project: project.ID }] },
  })).json;
  const tool = (action: string) => call(deps, "/agent/" + action, {
    token: key, method: "POST", body: { environment: env.ID, keys: [{ name: "MAIL_KEY" }] },
  });
  expect((await tool("placeholders")).status).toBe(200);
  await deps.db.exec("ALTER TABLE agent_placeholders RENAME COLUMN optional TO future_optional");
  try {
    await deps.db.exec("ALTER TABLE agent_placeholders RENAME COLUMN how_to_get TO future_guide");
    try {
      const overview = await call(deps, "/agents", { token: owner.token });
      expect(overview.status).toBe(200);
      expect(overview.json.connections[0]).toMatchObject({ pending_env: env.ID, missing: 1 });
      const pending = await call(deps, "/environments/" + env.ID + "/placeholders", { token: owner.token });
      expect(pending.json[0]).toMatchObject({ key_name: "MAIL_KEY", optional: false, how_to_get: "" });
      expect((await tool("readiness")).json.missing_required).toEqual(["MAIL_KEY"]);
      expect((await tool("placeholders")).status).toBe(503);
    } finally {
      await deps.db.exec("ALTER TABLE agent_placeholders RENAME COLUMN future_guide TO how_to_get");
    }
  } finally {
    await deps.db.exec("ALTER TABLE agent_placeholders RENAME COLUMN future_optional TO optional");
  }
});
