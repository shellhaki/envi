import { expect, test } from "bun:test";
import { call, newProject, newUser, testDeps } from "./helpers";
import { newKeyPair } from "../src/envelope";

// The proxy private key is a fixture: 32 bytes, base64. The upstream is faked
// through deps.fetchFn so the test can see exactly what header left Envi.
const proxyKey = Buffer.from(newKeyPair().privateKey).toString("base64");

test("secret proxy: policy allows, crossing asks, SSRF blocked, value never reaches agent", async () => {
  const deps = await testDeps({ proxyPrivateKey: proxyKey } as never);
  const owner = await newUser(deps);
  const other = await newUser(deps);
  const { project, env } = await newProject(deps, owner);
  const admin = (action: string, body: object) =>
    call(deps, "/agents", { token: owner.token, method: "POST", body: { org: owner.orgId, action, ...body } });
  const { key: token } = (await admin("create", {
    name: "nikka",
    projects: [{ project: project.ID, runtime: true }],
  })).json;
  const tool = (body: object) => call(deps, "/agent/proxy", { token, method: "POST", body });

  // A filled secret the owner opts into the proxy.
  const placeholders = "/environments/" + env.ID + "/placeholders";
  await call(deps, "/agent/placeholders", {
    token, method: "POST",
    body: { environment: env.ID, keys: [{ name: "PAYMENTS_KEY" }] },
  });
  const rows = (await call(deps, placeholders, { token: owner.token })).json;
  expect((await call(deps, placeholders, {
    token: owner.token, method: "POST",
    body: { id: rows[0].id, value: "fixture-stripe-value" },
  })).status).toBe(200);

  const upstream: { url: string; init: RequestInit }[] = [];
  (deps as never as { fetchFn: unknown }).fetchFn = async (url: string, init: RequestInit) => {
    upstream.push({ url, init });
    return new Response(JSON.stringify({ ok: true }), {
      status: 201, headers: { "content-type": "application/json" },
    });
  };

  const route = "/environments/" + env.ID + "/proxy";
  // No policy yet: deny by default, a card is filed, nothing goes upstream.
  const first = await tool({
    environment: env.ID, secret: "PAYMENTS_KEY", method: "POST",
    url: "https://api.payments.example.com/v1/charges", body: "amount=100",
  });
  expect(first.status).toBe(403);
  expect(first.json.approval).toMatchObject({ status: "pending", reason: "new_destination" });
  expect(upstream).toHaveLength(0);
  expect(JSON.stringify(first.json)).not.toContain("fixture-stripe-value");

  // Another account cannot see or answer the card.
  expect((await call(deps, route, { token: other.token })).status).toBe(403);
  let list = (await call(deps, route, { token: owner.token })).json;
  expect(list.pending).toHaveLength(1);
  expect(list.pending[0]).toMatchObject({
    agent: "nikka", secret_name: "PAYMENTS_KEY", host: "api.payments.example.com",
    method: "POST", path: "/v1/charges",
  });
  expect(JSON.stringify(list)).not.toContain("fixture-stripe-value");

  // Always allow creates a policy for that host/method/path; the retry runs
  // with the real key attached server-side and only the response returns.
  expect((await call(deps, route, {
    token: owner.token, method: "POST",
    body: { id: list.pending[0].id, decision: "always" },
  })).status).toBe(200);
  const allowed = await tool({
    environment: env.ID, secret: "PAYMENTS_KEY", method: "POST",
    url: "https://api.payments.example.com/v1/charges", body: "amount=100",
    headers: { Authorization: "Bearer agent-supplied", "Content-Type": "application/x-www-form-urlencoded" },
  });
  expect(allowed.status).toBe(200);
  expect(allowed.json).toMatchObject({ status: 201 });
  expect(allowed.json.body).toContain('"ok":true');
  expect(JSON.stringify(allowed.json)).not.toContain("fixture-stripe-value");
  expect(upstream).toHaveLength(1);
  const sent = new Headers(upstream[0].init.headers);
  expect(sent.get("authorization")).toBe("Bearer fixture-stripe-value");

  // Crossing the policy (new path) asks again instead of running.
  const crossing = await tool({
    environment: env.ID, secret: "PAYMENTS_KEY", method: "DELETE",
    url: "https://api.payments.example.com/v1/customers/cus_1",
  });
  expect(crossing.status).toBe(403);
  expect(upstream).toHaveLength(1);
  list = (await call(deps, route, { token: owner.token })).json;
  expect(list.pending).toHaveLength(1);
  // Deny is remembered for that exact request.
  await call(deps, route, {
    token: owner.token, method: "POST",
    body: { id: list.pending[0].id, decision: "deny" },
  });
  const denied = await tool({
    environment: env.ID, secret: "PAYMENTS_KEY", method: "DELETE",
    url: "https://api.payments.example.com/v1/customers/cus_1",
  });
  expect(denied.status).toBe(403);
  expect(denied.json.approval.status).toBe("denied");

  // SSRF shapes never reach upstream and never file a card.
  for (const url of [
    "http://api.payments.example.com/v1/charges",
    "https://169.254.169.254/latest/meta-data/",
    "https://localhost/v1/charges",
    "https://127.0.0.1/v1/charges",
    "https://10.0.0.5/v1/charges",
    "https://api.payments.example.com:8443/v1/charges",
    "https://user:pass@api.payments.example.com/v1/charges",
  ]) {
    const res = await tool({ environment: env.ID, secret: "PAYMENTS_KEY", method: "GET", url });
    expect(res.status).toBe(400);
  }
  expect(upstream).toHaveLength(1);

  // Receipts name the secret, destination and outcome, never the value.
  list = (await call(deps, route, { token: owner.token })).json;
  expect(list.policies).toHaveLength(1);
  expect(list.receipts.length).toBeGreaterThanOrEqual(3);
  expect(list.receipts.some((r: never) => (r as { outcome: string }).outcome === "allowed")).toBe(true);
  expect(JSON.stringify(list)).not.toContain("fixture-stripe-value");

  // Revoking the policy closes the door again.
  expect((await call(deps, route, {
    token: owner.token, method: "POST",
    body: { id: list.policies[0].id, decision: "revoke" },
  })).status).toBe(200);
  const after = await tool({
    environment: env.ID, secret: "PAYMENTS_KEY", method: "POST",
    url: "https://api.payments.example.com/v1/charges", body: "amount=100",
  });
  expect(after.status).toBe(403);
  expect(upstream).toHaveLength(1);
});

test("secret proxy: production needs explicit policy, allow once is single-use, rate limit holds", async () => {
  const deps = await testDeps({ proxyPrivateKey: proxyKey } as never);
  const owner = await newUser(deps);
  const { project, env } = await newProject(deps, owner);
  const { key: token } = (await call(deps, "/agents", {
    token: owner.token, method: "POST",
    body: { org: owner.orgId, action: "create", name: "nikka",
      projects: [{ project: project.ID, runtime: true, production: true }] },
  })).json;
  const tool = (body: object) => call(deps, "/agent/proxy", { token, method: "POST", body });
  await call(deps, "/agent/placeholders", {
    token, method: "POST", body: { environment: env.ID, keys: [{ name: "API_KEY" }] },
  });
  const placeholders = "/environments/" + env.ID + "/placeholders";
  const rows = (await call(deps, placeholders, { token: owner.token })).json;
  await call(deps, placeholders, {
    token: owner.token, method: "POST",
    body: { id: rows[0].id, value: "fixture-api-value" },
  });
  let upstream = 0;
  (deps as never as { fetchFn: unknown }).fetchFn = async () => {
    upstream++;
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  };
  const route = "/environments/" + env.ID + "/proxy";
  const list = async () => (await call(deps, route, { token: owner.token })).json;
  const decide = (id: string, decision: string) =>
    call(deps, route, { token: owner.token, method: "POST", body: { id, decision } });
  const req = {
    environment: env.ID, secret: "API_KEY", method: "GET",
    url: "https://api.example.com/v1/me",
  };

  // Allow once: the retry runs, the next identical call asks again.
  expect((await tool(req)).status).toBe(403);
  await decide((await list()).pending[0].id, "once");
  expect((await tool(req)).status).toBe(200);
  expect(upstream).toBe(1);
  expect((await tool(req)).status).toBe(403);
  expect(upstream).toBe(1);

  // Production: an always policy created in production carries the explicit
  // production approval; without it the card comes back.
  await deps.db.exec("UPDATE environments SET is_production=true WHERE id=$1", [env.ID]);
  const prodReq = { ...req, url: "https://api.example.com/v1/prod" };
  expect((await tool(prodReq)).status).toBe(403);
  const card = (await list()).pending.find((p: { path: string }) => p.path === "/v1/prod");
  expect(card).toBeTruthy();
  await decide(card.id, "always");
  expect((await tool(prodReq)).status).toBe(200);
  expect(upstream).toBe(2);

  // Rate limit: policy allows 60/min by default; fill the minute and check.
  await deps.db.exec(
    `INSERT INTO agent_proxy_receipts(connection_id,environment_id,secret_name,host,method,path,outcome)
     SELECT connection_id,environment_id,'API_KEY','api.example.com','GET','/v1/prod','allowed'
       FROM agent_proxy_policies WHERE environment_id='${env.ID}' LIMIT 1`);
  await deps.db.exec(
    `INSERT INTO agent_proxy_receipts(connection_id,environment_id,secret_name,host,method,path,outcome)
     SELECT connection_id,environment_id,'API_KEY','api.example.com','GET','/v1/prod','allowed'
       FROM agent_proxy_receipts r, generate_series(1,60) WHERE r.environment_id='${env.ID}' LIMIT 60`);
  expect((await tool(prodReq)).status).toBe(429);
  expect(upstream).toBe(2);
});

test("transparent default: known provider auto-policy, routes, opt-out, non-proxyable", async () => {
  const deps = await testDeps({ proxyPrivateKey: proxyKey } as never);
  const owner = await newUser(deps);
  const { project, env } = await newProject(deps, owner);
  const { key: token } = (await call(deps, "/agents", {
    token: owner.token, method: "POST",
    body: { org: owner.orgId, action: "create", name: "coder",
      projects: [{ project: project.ID, runtime: true }] },
  })).json;
  // Manager saves known-provider + non-proxyable secrets: no policy form.
  expect((await call(deps, "/environments/" + env.ID + "/secrets", {
    token: owner.token, method: "PUT",
    body: { OPENAI_API_KEY: "fixture-openai-value", DATABASE_URL: "postgres://fixture" },
  })).status).toBe(204);
  const route = "/environments/" + env.ID + "/proxy";
  const list = (await call(deps, route, { token: owner.token })).json;
  expect(list.policies).toHaveLength(1);
  expect(list.policies[0]).toMatchObject({
    secret_name: "OPENAI_API_KEY", host: "api.openai.com", source: "auto",
    allow_production: false,
  });
  expect(JSON.stringify(list)).not.toContain("fixture-openai-value");
  expect(list.secrets.find((s: { name: string }) => s.name === "DATABASE_URL").provider_host).toBeNull();

  const routes = (await call(deps, "/agent/proxy_routes", {
    token, method: "POST", body: { environment: env.ID },
  })).json;
  expect(routes.routes).toEqual([expect.objectContaining({
    host: "api.openai.com", secret: "OPENAI_API_KEY",
  })]);

  // Default policy: call runs with no approval card, value attached upstream.
  let sentAuth = "";
  (deps as never as { fetchFn: unknown }).fetchFn = async (_url: string, init: RequestInit) => {
    sentAuth = new Headers(init.headers).get("authorization") ?? "";
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  };
  const ok = await call(deps, "/agent/proxy", {
    token, method: "POST",
    body: { environment: env.ID, secret: "OPENAI_API_KEY", method: "GET",
      url: "https://api.openai.com/v1/models" },
  });
  expect(ok.status).toBe(200);
  expect(sentAuth).toBe("Bearer fixture-openai-value");
  expect(JSON.stringify(ok.json)).not.toContain("fixture-openai-value");

  // Unknown destination for a known secret files a card naming host + secret.
  const unknown = await call(deps, "/agent/proxy", {
    token, method: "POST",
    body: { environment: env.ID, secret: "OPENAI_API_KEY", method: "GET",
      url: "https://api.other.example.com/v1/models" },
  });
  expect(unknown.status).toBe(403);
  expect(unknown.json.message).toContain("api.other.example.com");
  expect(unknown.json.message).toContain("OPENAI_API_KEY");

  // Opt-out deletes policies and blocks the proxy for that secret.
  expect((await call(deps, route, {
    token: owner.token, method: "POST",
    body: { decision: "opt_out", secret: "OPENAI_API_KEY", opt_out: true },
  })).status).toBe(200);
  const after = (await call(deps, route, { token: owner.token })).json;
  expect(after.policies).toHaveLength(0);
  const blocked = await call(deps, "/agent/proxy", {
    token, method: "POST",
    body: { environment: env.ID, secret: "OPENAI_API_KEY", method: "GET",
      url: "https://api.openai.com/v1/models" },
  });
  expect(blocked.status).toBe(403);
  expect(blocked.json.code).toBe("proxy_opted_out");
});

test("secret proxy: deleted or rotated secrets never send the stale sealed value", async () => {
  const deps = await testDeps({ proxyPrivateKey: proxyKey } as never);
  const owner = await newUser(deps);
  const { project, env } = await newProject(deps, owner);
  const { key: token } = (await call(deps, "/agents", {
    token: owner.token, method: "POST",
    body: { org: owner.orgId, action: "create", name: "coder",
      projects: [{ project: project.ID, runtime: true }] },
  })).json;
  const sent: string[] = [];
  (deps as never as { fetchFn: unknown }).fetchFn = async (_url: string, init: RequestInit) => {
    sent.push(new Headers(init.headers).get("authorization") ?? "");
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  };
  const route = "/environments/" + env.ID + "/proxy";
  const list = async () => (await call(deps, route, { token: owner.token })).json;
  const tool = (secret: string, url: string) => call(deps, "/agent/proxy", {
    token, method: "POST", body: { environment: env.ID, secret, method: "GET", url },
  });

  await call(deps, "/environments/" + env.ID + "/secrets", {
    token: owner.token, method: "PUT", body: { OPENAI_API_KEY: "fixture-old-value" },
  });
  expect((await tool("OPENAI_API_KEY", "https://api.openai.com/v1/models")).status).toBe(200);
  expect(sent).toEqual(["Bearer fixture-old-value"]);

  // Rotation through a path that does not refresh the policy (CLI snapshot,
  // agent write): the policy still seals the old version. It must not run;
  // a fresh card lets the manager re-approve the current value.
  await deps.db.exec(
    "UPDATE agent_proxy_policies SET version_id = gen_random_uuid() WHERE environment_id = $1", [env.ID]);
  const stale = await tool("OPENAI_API_KEY", "https://api.openai.com/v1/models");
  expect(stale.status).toBe(403);
  expect(stale.json.approval.status).toBe("pending");
  expect(sent).toEqual(["Bearer fixture-old-value"]);
  const card = (await list()).pending[0];
  expect((await call(deps, route, {
    token: owner.token, method: "POST", body: { id: card.id, decision: "always" },
  })).status).toBe(200);
  expect((await tool("OPENAI_API_KEY", "https://api.openai.com/v1/models")).status).toBe(200);
  expect(sent).toHaveLength(2);

  // Allow-once approved for one version does not spend on another.
  await call(deps, "/environments/" + env.ID + "/secrets", {
    token: owner.token, method: "PUT", body: { PAYMENTS_KEY: "fixture-payments-value" },
  });
  expect((await tool("PAYMENTS_KEY", "https://api.payments.example.com/v1/me")).status).toBe(403);
  const onceCard = (await list()).pending.find((p: { secret_name: string }) => p.secret_name === "PAYMENTS_KEY");
  await call(deps, route, { token: owner.token, method: "POST", body: { id: onceCard.id, decision: "once" } });
  await deps.db.exec(
    "UPDATE agent_proxy_requests SET version_id = gen_random_uuid() WHERE id = $1", [onceCard.id]);
  const staleOnce = await tool("PAYMENTS_KEY", "https://api.payments.example.com/v1/me");
  expect(staleOnce.status).toBe(403);
  expect(staleOnce.json.approval.status).toBe("pending");
  expect(sent).toHaveLength(2);

  // Deleting the secret deletes its policies and blocks the proxy outright.
  expect((await call(deps, "/environments/" + env.ID + "/secrets/OPENAI_API_KEY", {
    token: owner.token, method: "DELETE",
  })).status).toBe(204);
  expect((await list()).policies.filter((p: { secret_name: string }) => p.secret_name === "OPENAI_API_KEY")).toHaveLength(0);
  const deleted = await tool("OPENAI_API_KEY", "https://api.openai.com/v1/models");
  expect(deleted.status).toBe(403);
  expect(deleted.json.code).toBe("proxy_secret_unavailable");
  expect(sent).toHaveLength(2);
  expect(JSON.stringify(deleted.json)).not.toContain("fixture-old-value");
});
