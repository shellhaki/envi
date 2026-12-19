import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { usersFile } from "../src/services/instance";
import { call, newUser, testDeps } from "./helpers";

const github = { github: { clientId: "iv1_testid", secret: "s3cr3t" } };

function stubGitHub(emails: unknown, token: unknown = { access_token: "gho_x" }) {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes("access_token")) return new Response(JSON.stringify(token), { status: 200 });
    if (url.includes("/user/emails")) return new Response(JSON.stringify(emails), { status: 200 });
    throw new Error(`unexpected fetch ${url}`);
  }) as typeof fetch;
}

afterEach(() => {
  globalThis.fetch = fetch;
});

async function startState(next = "/dashboard") {
  const deps = await testDeps(github);
  const started = await call(deps, "/auth/github/start", { method: "POST", body: { next } });
  expect(started.status).toBe(200);
  const state = new URL(started.json.url).searchParams.get("state");
  expect(started.json.url).toContain("github.com/login/oauth/authorize");
  expect(started.json.url).toContain("client_id=iv1_testid");
  expect(state).toBeString();
  return { deps, state: state as string };
}

describe("github oauth", () => {
  test("start hands back a GitHub page and remembers next", async () => {
    const { deps, state } = await startState();
    const stored = await deps.redis.get(`oauth:${state}`);
    expect(stored).toBe(JSON.stringify({ next: "/dashboard" }));
  });

  test("start stores only a same-origin next path", async () => {
    for (const [next, stored] of [
      ["/dashboard", "/dashboard"],
      ["/projects/p1?tab=secrets#top", "/projects/p1?tab=secrets#top"],
      ["https://envi.test/dashboard", "/dashboard"],
      ["/\\evil.com", ""],
      ["https://evil.com/dashboard", ""],
      ["//evil.com/dashboard", ""],
    ] as const) {
      const { deps, state } = await startState(next);
      expect(JSON.parse((await deps.redis.get(`oauth:${state}`))!)).toEqual({ next: stored });
    }
  });

  test("start is off without a client id and secret", async () => {
    const deps = await testDeps();
    expect((await call(deps, "/auth/github/start", { method: "POST", body: {} })).status).toBe(404);
    const inst = await call(deps, "/instance");
    expect(inst.json.oauth).toEqual([]);
  });

  test("start is off on users-file instances", async () => {
    const path = join(mkdtempSync(join(tmpdir(), "envi-users-")), "users.toml");
    writeFileSync(path, `[[user]]\\nemail = "a@example.com"\\nrole = "admin"\\npassword = "admin password 1"\\n`);
    const deps = await testDeps(github);
    deps.users = usersFile(path);
    expect((await call(deps, "/auth/github/start", { method: "POST", body: {} })).status).toBe(404);
  });

  test("instance advertises github when it is on", async () => {
    const deps = await testDeps(github);
    expect((await call(deps, "/instance")).json.oauth).toEqual(["github"]);
  });

  test("callback provisions an account from the verified email", async () => {
    const { deps, state } = await startState();
    stubGitHub([{ email: "GH@Example.com", primary: true, verified: true }]);
    const done = await call(deps, "/auth/github/callback", { method: "POST", body: { code: "c", state } });
    expect(done.status).toBe(200);
    expect(done.json.access_token).toBeString();
    const me = await call(deps, "/me", { token: done.json.access_token });
    expect(me.json.Email).toBe("gh@example.com");
    expect((await call(deps, "/auth/github/callback", { method: "POST", body: { code: "c", state } })).status).toBe(401);
  });

  test("callback falls back to any verified email", async () => {
    const { deps, state } = await startState();
    stubGitHub([
      { email: "old@example.com", primary: true, verified: false },
      { email: "new@example.com", primary: false, verified: true },
    ]);
    const done = await call(deps, "/auth/github/callback", { method: "POST", body: { code: "c", state } });
    expect(done.status).toBe(200);
    const me = await call(deps, "/me", { token: done.json.access_token });
    expect(me.json.Email).toBe("new@example.com");
  });

  test("callback refuses unknown states and unverified emails", async () => {
    const { deps } = await startState();
    stubGitHub([]);
    expect((await call(deps, "/auth/github/callback", { method: "POST", body: { code: "c", state: "nope" } })).status).toBe(401);
    const again = await startState();
    stubGitHub([{ email: "u@example.com", primary: true, verified: false }]);
    const refused = await call(again.deps, "/auth/github/callback", { method: "POST", body: { code: "c", state: again.state } });
    expect(refused.status).toBe(401);
  });

  test("callback keeps password accounts on their password", async () => {
    const { deps, state } = await startState();
    const user = await newUser(deps);
    await deps.db.exec(`UPDATE users SET auth_key_hash = decode('00','hex') WHERE id = $1`, [user.userId]);
    stubGitHub([{ email: user.email, primary: true, verified: true }]);
    const refused = await call(deps, "/auth/github/callback", { method: "POST", body: { code: "c", state } });
    expect(refused.status).toBe(409);
    expect(refused.json.code).toBe("password_required");
  });
});
