import { expect, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import { call, newProject, newUser, testDeps } from "./helpers";
import { newKeyPair } from "../src/envelope";

// Minted credentials: the manager seals provider config to the mint key, the
// agent receives a short-lived scoped credential, and the long-lived provider
// secret never appears in cards, receipts or list payloads. Providers are
// faked through deps.fetchFn.
const mintKey = Buffer.from(newKeyPair().privateKey).toString("base64");
const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
const githubPem = rsa.privateKey.export({ type: "pkcs8", format: "pem" }) as string;

async function setup() {
  const deps = await testDeps({ proxyPrivateKey: mintKey } as never);
  const owner = await newUser(deps);
  const other = await newUser(deps);
  const { project, env } = await newProject(deps, owner);
  const { key: token } = (await call(deps, "/agents", {
    token: owner.token, method: "POST",
    body: { org: owner.orgId, action: "create", name: "nikka",
      projects: [{ project: project.ID, runtime: true, production: true }] },
  })).json;
  const route = "/environments/" + env.ID + "/minted";
  const list = async () => (await call(deps, route, { token: owner.token })).json;
  const connection = (await list()).connections[0].connection;
  const upstream: { url: string; init: RequestInit }[] = [];
  (deps as never as { fetchFn: unknown }).fetchFn = async (url: string, init: RequestInit) => {
    upstream.push({ url, init });
    if (url.includes("api.github.com")) {
      if (init.method === "DELETE") return new Response(null, { status: 204 });
      return new Response(JSON.stringify({
        token: "ghs_fixture_minted_token",
        expires_at: new Date(Date.now() + 3600_000).toISOString(),
      }), { status: 201, headers: { "content-type": "application/json" } });
    }
    return new Response(
      `<AssumeRoleResponse><AssumeRoleResult><Credentials>` +
      `<AccessKeyId>ASIAFIXTURE</AccessKeyId><SecretAccessKey>fixture-aws-minted-secret</SecretAccessKey>` +
      `<SessionToken>fixture-session-token</SessionToken>` +
      `<Expiration>${new Date(Date.now() + 3600_000).toISOString()}</Expiration>` +
      `</Credentials></AssumeRoleResult></AssumeRoleResponse>`,
      { status: 200, headers: { "content-type": "text/xml" } });
  };
  const mint = (body: object) => call(deps, "/agent/mint", { token, method: "POST", body });
  const manage = (body: object) =>
    call(deps, route, { token: owner.token, method: "POST", body });
  return { deps, owner, other, env, token, route, list, connection, upstream, mint, manage };
}

test("minted github: policy mints scoped token, crossing asks, deny remembered, revoke calls github", async () => {
  const s = await setup();
  // Invalid scope is rejected and nothing is stored.
  const bad = await s.manage({
    connection: s.connection, provider: "github", name: "GITHUB_TOKEN",
    config: { app_id: "123", installation_id: "456", private_key: githubPem },
    scope: { repositories: ["../evil"], permissions: { contents: "admin" } },
    max_ttl_seconds: 3600,
  });
  expect(bad.status).toBe(400);
  expect((await s.list()).policies).toHaveLength(0);

  const created = await s.manage({
    connection: s.connection, provider: "github", name: "GITHUB_TOKEN",
    config: { app_id: "123", installation_id: "456", private_key: githubPem },
    scope: { repositories: ["sintry"], permissions: { contents: "read" } },
    max_ttl_seconds: 3600,
  });
  expect(created.status).toBe(201);

  // Another account cannot see policies or cards.
  expect((await call(s.deps, s.route, { token: s.other.token })).status).toBe(403);

  const ok = await s.mint({
    environment: s.env.ID, provider: "github", name: "GITHUB_TOKEN",
    scope: { repositories: ["sintry"], permissions: { contents: "read" } },
    ttl_seconds: 1800,
  });
  expect(ok.status).toBe(200);
  expect(ok.json.credential.token).toBe("ghs_fixture_minted_token");
  expect(ok.json.expires_at).toBeTruthy();
  expect(s.upstream).toHaveLength(1);
  expect(s.upstream[0].url).toContain("/app/installations/456/access_tokens");
  const sent = JSON.parse(s.upstream[0].init.body as string);
  expect(sent).toEqual({ repositories: ["sintry"], permissions: { contents: "read" } });
  const auth = new Headers(s.upstream[0].init.headers).get("authorization")!;
  expect(auth.startsWith("Bearer eyJ")).toBe(true);

  // Write permission crosses policy: card, no upstream call.
  const crossing = await s.mint({
    environment: s.env.ID, provider: "github", name: "GITHUB_TOKEN",
    scope: { repositories: ["sintry"], permissions: { contents: "write" } },
    ttl_seconds: 1800,
  });
  expect(crossing.status).toBe(403);
  expect(crossing.json.approval.status).toBe("pending");
  expect(s.upstream).toHaveLength(1);
  let list = await s.list();
  expect(list.pending).toHaveLength(1);
  expect(JSON.stringify(list)).not.toContain("PRIVATE KEY");
  expect(JSON.stringify(list)).not.toContain("ghs_fixture_minted_token");
  expect(list.mints).toHaveLength(1);
  expect(list.receipts.some((r: { outcome: string }) => r.outcome === "minted")).toBe(true);

  // Deny is remembered for the exact scope.
  await s.manage({ id: list.pending[0].id, decision: "deny" });
  const denied = await s.mint({
    environment: s.env.ID, provider: "github", name: "GITHUB_TOKEN",
    scope: { repositories: ["sintry"], permissions: { contents: "write" } },
    ttl_seconds: 1800,
  });
  expect(denied.status).toBe(403);
  expect(denied.json.approval.status).toBe("denied");
  expect(s.upstream).toHaveLength(1);

  // Revoking the active mint calls GitHub's token revocation endpoint.
  list = await s.list();
  expect((await s.manage({ id: list.mints[0].id, decision: "revoke_mint" })).status).toBe(200);
  expect(s.upstream.some((u) => u.init.method === "DELETE")).toBe(true);
  list = await s.list();
  expect(list.mints[0].revoked_at).toBeTruthy();
  expect(JSON.stringify(list)).not.toContain("ghs_fixture_minted_token");
});

test("minted aws: scoped session policy, ttl cap, production card, allow once single-use", async () => {
  const s = await setup();
  const created = await s.manage({
    connection: s.connection, provider: "aws", name: "AWS_SESSION",
    config: {
      access_key_id: "AKIAFIXTURE12345678", secret_access_key: "fixture-aws-long-lived",
      region: "eu-west-1", role_arn: "arn:aws:iam::123456789012:role/envi-agent",
    },
    scope: { actions: ["s3:GetObject"], resources: ["arn:aws:s3:::bucket/*"] },
    max_ttl_seconds: 3600,
  });
  expect(created.status).toBe(201);

  const ok = await s.mint({
    environment: s.env.ID, provider: "aws", name: "AWS_SESSION",
    scope: { actions: ["s3:GetObject"], resources: ["arn:aws:s3:::bucket/*"] },
    ttl_seconds: 900,
  });
  expect(ok.status).toBe(200);
  expect(ok.json.credential.access_key_id).toBe("ASIAFIXTURE");
  expect(s.upstream).toHaveLength(1);
  expect(s.upstream[0].url).toBe("https://sts.eu-west-1.amazonaws.com/");
  const body = new URLSearchParams(s.upstream[0].init.body as string);
  expect(body.get("Action")).toBe("AssumeRole");
  expect(body.get("DurationSeconds")).toBe("900");
  expect(JSON.parse(body.get("Policy")!).Statement[0]).toMatchObject({
    Effect: "Allow", Action: ["s3:GetObject"], Resource: ["arn:aws:s3:::bucket/*"],
  });
  const auth = new Headers(s.upstream[0].init.headers).get("authorization")!;
  expect(auth).toContain("AWS4-HMAC-SHA256");
  expect(auth).not.toContain("fixture-aws-long-lived");

  // TTL over the cap and wildcard actions are rejected, nothing minted.
  expect((await s.mint({
    environment: s.env.ID, provider: "aws", name: "AWS_SESSION",
    scope: { actions: ["s3:GetObject"], resources: ["arn:aws:s3:::bucket/*"] },
    ttl_seconds: 7200,
  })).status).toBe(400);
  expect((await s.mint({
    environment: s.env.ID, provider: "aws", name: "AWS_SESSION",
    scope: { actions: ["*"], resources: ["*"] }, ttl_seconds: 900,
  })).status).toBe(400);
  expect(s.upstream).toHaveLength(1);

  // Production crosses without explicit allowance: card, allow once is
  // single-use, and list payloads never carry long-lived or minted values.
  await s.deps.db.exec("UPDATE environments SET is_production=true WHERE id=$1", [s.env.ID]);
  const req = {
    environment: s.env.ID, provider: "aws", name: "AWS_SESSION",
    scope: { actions: ["s3:GetObject"], resources: ["arn:aws:s3:::bucket/*"] },
    ttl_seconds: 900,
  };
  expect((await s.mint(req)).status).toBe(403);
  let list = await s.list();
  expect(list.pending).toHaveLength(1);
  expect(list.pending[0].reason).toBe("production");
  await s.manage({ id: list.pending[0].id, decision: "once" });
  expect((await s.mint(req)).status).toBe(200);
  expect((await s.mint(req)).status).toBe(403);
  list = await s.list();
  const text = JSON.stringify(list);
  expect(text).not.toContain("fixture-aws-long-lived");
  expect(text).not.toContain("fixture-aws-minted-secret");
  expect(text).not.toContain("fixture-session-token");
});

test("mint merge keeps grants separate: no action/resource cross-product", async () => {
  const { mergeScope, scopeWithin } = await import("../src/services/minted");
  const bucketA = "arn:aws:s3:::bucket-a/*";
  const bucketB = "arn:aws:s3:::bucket-b/*";
  const merged = mergeScope("aws",
    { actions: ["s3:GetObject"], resources: [bucketA] },
    { actions: ["s3:PutObject"], resources: [bucketB] });
  expect(scopeWithin("aws", merged, { actions: ["s3:GetObject"], resources: [bucketA] })).toBe(true);
  expect(scopeWithin("aws", merged, { actions: ["s3:PutObject"], resources: [bucketB] })).toBe(true);
  // The combinations nobody approved must not become silently allowed.
  expect(scopeWithin("aws", merged, { actions: ["s3:GetObject"], resources: [bucketB] })).toBe(false);
  expect(scopeWithin("aws", merged, { actions: ["s3:PutObject"], resources: [bucketA] })).toBe(false);
  expect(scopeWithin("aws", merged, { actions: ["s3:GetObject", "s3:PutObject"], resources: [bucketA] })).toBe(false);

  const github = mergeScope("github",
    { repositories: ["api"], permissions: { contents: "read" } },
    { repositories: ["web"], permissions: { contents: "write" } });
  expect(scopeWithin("github", github, { repositories: ["api"], permissions: { contents: "read" } })).toBe(true);
  expect(scopeWithin("github", github, { repositories: ["web"], permissions: { contents: "write" } })).toBe(true);
  expect(scopeWithin("github", github, { repositories: ["api"], permissions: { contents: "write" } })).toBe(false);

  // Policies written before grants existed are one flat scope and still work.
  expect(scopeWithin("aws", { actions: ["s3:GetObject"], resources: [bucketA] },
    { actions: ["s3:GetObject"], resources: [bucketA] })).toBe(true);
});
