import { expect, test } from "bun:test";
import { call, newProject, newUser, testDeps } from "./helpers";
import { newKeyPair, open } from "../src/envelope";
import { secretBound } from "../src/services/keys";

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
  expect((await admin("disconnect", { agent, connection })).status).toBe(200);
  expect(
    (await tool("placeholders", { ...input, environment: env.ID })).status,
  ).toBe(403);
});
