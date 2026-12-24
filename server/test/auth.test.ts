import { describe, expect, test } from "bun:test";
import { provision } from "../src/services/workspace";
import { call, newProject, newUser, testDeps } from "./helpers";

describe("login codes", () => {
  test("a code signs in an existing account", async () => {
    const deps = await testDeps();
    const user = await newUser(deps);

    expect((await call(deps, "/auth/request-otp", { method: "POST", body: { email: user.email } })).status).toBe(202);
    const code = deps.mailer.codeFor(user.email);
    expect(code).toHaveLength(6);

    const signedIn = await call(deps, "/auth/verify-otp", { method: "POST", body: { email: user.email, code } });
    expect(signedIn.status).toBe(200);
    expect(signedIn.json.expires_in).toBe(900);

    const me = await call(deps, "/me", { token: signedIn.json.access_token });
    expect(me.status).toBe(200);
    expect(me.json.ID).toBe(user.userId);

    // Email matching ignores case.
    await call(deps, "/auth/request-otp", { method: "POST", body: { email: user.email.toUpperCase() } });
    const again = await call(deps, "/auth/verify-otp", { method: "POST", body: { email: user.email, code: deps.mailer.codeFor(user.email.toUpperCase()) } });
    const meAgain = await call(deps, "/me", { token: again.json.access_token });
    expect(meAgain.json.ID).toBe(user.userId);
  });

  test("a code works only once", async () => {
    const deps = await testDeps();
    const { email } = await newUser(deps);
    await call(deps, "/auth/request-otp", { method: "POST", body: { email } });
    const code = deps.mailer.codeFor(email);
    expect((await call(deps, "/auth/verify-otp", { method: "POST", body: { email, code } })).status).toBe(200);
    expect((await call(deps, "/auth/verify-otp", { method: "POST", body: { email, code } })).status).toBe(401);
  });

  test("a wrong code is refused and guesses run out", async () => {
    const deps = await testDeps();
    const { email } = await newUser(deps);
    await call(deps, "/auth/request-otp", { method: "POST", body: { email } });
    const code = deps.mailer.codeFor(email);
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 10; i++) {
      expect((await call(deps, "/auth/verify-otp", { method: "POST", body: { email, code: wrong } })).status).toBe(401);
    }
    // Out of guesses: even the right code is refused, as too many attempts.
    expect((await call(deps, "/auth/verify-otp", { method: "POST", body: { email, code } })).status).toBe(429);
  });

  test("the same code cannot be redeemed twice at once", async () => {
    const deps = await testDeps();
    const { email } = await newUser(deps);
    await call(deps, "/auth/request-otp", { method: "POST", body: { email } });
    const code = deps.mailer.codeFor(email);
    const attempt = () => call(deps, "/auth/verify-otp", { method: "POST", body: { email, code } });
    const [a, b] = await Promise.all([attempt(), attempt()]);
    expect([a.status, b.status].sort()).toEqual([200, 401]);
  });

  test("request-otp is rate limited per IP across addresses", async () => {
    const deps = await testDeps();
    for (let i = 0; i < 120; i++) {
      expect((await call(deps, "/auth/request-otp", { method: "POST", body: { email: `flood-${i}@example.com` } })).status).toBe(202);
    }
    expect((await call(deps, "/auth/request-otp", { method: "POST", body: { email: "flood-120@example.com" } })).status).toBe(429);
  });

  test("verify-otp is rate limited per IP before any account check", async () => {
    const deps = await testDeps();
    for (let i = 0; i < 120; i++) {
      expect((await call(deps, "/auth/verify-otp", { method: "POST", body: { email: `ghost-${i}@example.com`, code: "000000" } })).status).toBe(404);
    }
    expect((await call(deps, "/auth/verify-otp", { method: "POST", body: { email: "ghost-120@example.com", code: "000000" } })).status).toBe(429);
  });

  test("requests are rate limited per email", async () => {
    const deps = await testDeps();
    const { email } = await newUser(deps);
    for (let i = 0; i < 20; i++) await call(deps, "/auth/request-otp", { method: "POST", body: { email } });
    const limited = await call(deps, "/auth/request-otp", { method: "POST", body: { email } });
    expect(limited.status).toBe(429);
    expect(limited.json.code).toBe("rate_limited");
  });

  test("bad input is a 400", async () => {
    const deps = await testDeps();
    expect((await call(deps, "/auth/request-otp", { method: "POST", body: { email: "nope" } })).status).toBe(400);
    expect((await call(deps, "/auth/request-otp", { method: "POST", body: "not json" })).status).toBe(400);
    expect((await call(deps, "/auth/verify-otp", { method: "POST", body: { email: "a@b.co" } })).status).toBe(400);
  });
});

describe("sessions", () => {
  test("a refresh token is used up when refreshed", async () => {
    const deps = await testDeps();
    const user = await newUser(deps);
    const refreshed = await call(deps, "/auth/refresh", { method: "POST", body: { refresh_token: user.refresh } });
    expect(refreshed.status).toBe(200);
    expect(refreshed.json.refresh_token).not.toBe(user.refresh);
    expect((await call(deps, "/me", { token: refreshed.json.access_token })).status).toBe(200);

    // Past the grace window (600 seconds) the old token is rejected, but reusing it must not revoke
    // the replacement chain: a late legitimate presentation punished the legitimate user, and the
    // attacker gains nothing because the rejection mints no tokens.
    await deps.db.exec(`UPDATE sessions SET revoked_at = now() - interval '700 seconds' WHERE replaced_by IS NOT NULL`);
    expect((await call(deps, "/auth/refresh", { method: "POST", body: { refresh_token: user.refresh } })).status).toBe(401);
    expect((await call(deps, "/me", { token: refreshed.json.access_token })).status).toBe(200);
    expect((await call(deps, "/auth/refresh", { method: "POST", body: { refresh_token: refreshed.json.refresh_token } })).status).toBe(200);
  });

  test("post-grace reuse of a dead api key session still ends the chain", async () => {
    const deps = await testDeps();
    const user = await newUser(deps);
    const created = await call(deps, "/me/api-keys", { method: "POST", token: user.token, body: { name: "ci", permission: "read" } });
    expect(created.status).toBe(201);
    const session = await call(deps, "/auth/api-key", { method: "POST", body: { key: created.json.secret } });
    expect(session.status).toBe(200);
    const rotated = await call(deps, "/auth/refresh", { method: "POST", body: { refresh_token: session.json.refresh_token } });
    expect(rotated.status).toBe(200);
    // The key lapses, then the already-spent original token is presented again past grace.
    await deps.db.exec(`UPDATE api_tokens SET expires_at = now() - interval '1 second' WHERE id = $1`, [created.json.id]);
    await deps.db.exec(`UPDATE sessions SET revoked_at = now() - interval '700 seconds' WHERE replaced_by IS NOT NULL`);
    expect((await call(deps, "/auth/refresh", { method: "POST", body: { refresh_token: session.json.refresh_token } })).status).toBe(401);
    // The dead key ends even the successor session, not just the spent presentation.
    expect((await call(deps, "/me", { token: rotated.json.access_token })).status).toBe(401);
    expect((await call(deps, "/auth/refresh", { method: "POST", body: { refresh_token: rotated.json.refresh_token } })).status).toBe(401);
  });

  test("two refreshes of the same token at once both succeed", async () => {
    const deps = await testDeps();
    const user = await newUser(deps);
    const refresh = () => call(deps, "/auth/refresh", { method: "POST", body: { refresh_token: user.refresh } });
    const [a, b] = await Promise.all([refresh(), refresh()]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(a.json.refresh_token).not.toBe(b.json.refresh_token);
    for (const r of [a, b]) {
      expect((await call(deps, "/me", { token: r.json.access_token })).status).toBe(200);
      expect((await call(deps, "/auth/refresh", { method: "POST", body: { refresh_token: r.json.refresh_token } })).status).toBe(200);
    }
  });

  test("the grace window mints one extra pair and no more", async () => {
    const deps = await testDeps();
    const user = await newUser(deps);
    const first = await call(deps, "/auth/refresh", { method: "POST", body: { refresh_token: user.refresh } });
    expect(first.status).toBe(200);
    // The one grace redemption for a racing second request.
    const grace = await call(deps, "/auth/refresh", { method: "POST", body: { refresh_token: user.refresh } });
    expect(grace.status).toBe(200);
    // Further redemptions of the same old token are refused, without killing the two live pairs.
    expect((await call(deps, "/auth/refresh", { method: "POST", body: { refresh_token: user.refresh } })).status).toBe(401);
    expect((await call(deps, "/me", { token: first.json.access_token })).status).toBe(200);
    expect((await call(deps, "/me", { token: grace.json.access_token })).status).toBe(200);
  });

  test("the grace window ends when the new session does", async () => {
    const deps = await testDeps();
    const user = await newUser(deps);
    const first = await call(deps, "/auth/refresh", { method: "POST", body: { refresh_token: user.refresh } });
    // Signing out of the new session means the old token can't bring the person back in.
    expect((await call(deps, "/auth/logout", { method: "POST", body: { refresh_token: first.json.refresh_token } })).status).toBe(204);
    expect((await call(deps, "/auth/refresh", { method: "POST", body: { refresh_token: user.refresh } })).status).toBe(401);
  });

  test("a logged-out token gets no grace", async () => {
    const deps = await testDeps();
    const user = await newUser(deps);
    await call(deps, "/auth/logout", { method: "POST", body: { refresh_token: user.refresh } });
    expect((await call(deps, "/auth/refresh", { method: "POST", body: { refresh_token: user.refresh } })).status).toBe(401);
  });

  test("logout ends the session", async () => {
    const deps = await testDeps();
    const user = await newUser(deps);
    expect((await call(deps, "/auth/logout", { method: "POST", body: { refresh_token: user.refresh } })).status).toBe(204);
    expect((await call(deps, "/auth/refresh", { method: "POST", body: { refresh_token: user.refresh } })).status).toBe(401);
  });

  test("signed-in routes need a valid token", async () => {
    const deps = await testDeps();
    expect((await call(deps, "/me")).status).toBe(401);
    expect((await call(deps, "/me", { token: "garbage" })).status).toBe(401);
    expect((await call(deps, "/projects", { token: "garbage" })).status).toBe(401);
  });
});

describe("device login", () => {
  test("the CLI gets tokens once the browser approves", async () => {
    const deps = await testDeps();
    const user = await newUser(deps);
    const start = await call(deps, "/auth/device/code", { method: "POST" });
    expect(start.status).toBe(200);
    expect(start.json.verification_uri).toBe("https://envi.test/device");
    expect(start.json.verification_uri_complete).toContain(encodeURIComponent(start.json.user_code));

    const pending = await call(deps, "/auth/device/token", { method: "POST", body: { device_code: start.json.device_code } });
    expect(pending.status).toBe(400);
    expect(pending.json.code).toBe("authorization_pending");

    const approve = await call(deps, "/auth/device/approve", { method: "POST", token: user.token, body: { user_code: start.json.user_code.toLowerCase() } });
    expect(approve.status).toBe(204);

    const done = await call(deps, "/auth/device/token", { method: "POST", body: { device_code: start.json.device_code } });
    expect(done.status).toBe(200);
    const me = await call(deps, "/me", { token: done.json.access_token });
    expect(me.json.ID).toBe(user.userId);

    const reused = await call(deps, "/auth/device/token", { method: "POST", body: { device_code: start.json.device_code } });
    expect(reused.status).toBe(400);
  });

  test("a denied code tells the CLI", async () => {
    const deps = await testDeps();
    const user = await newUser(deps);
    const start = await call(deps, "/auth/device/code", { method: "POST" });
    expect((await call(deps, "/auth/device/deny", { method: "POST", token: user.token, body: { user_code: start.json.user_code } })).status).toBe(204);
    const denied = await call(deps, "/auth/device/token", { method: "POST", body: { device_code: start.json.device_code } });
    expect(denied.json.code).toBe("access_denied");
  });

  test("an unknown code is refused", async () => {
    const deps = await testDeps();
    const user = await newUser(deps);
    expect((await call(deps, "/auth/device/approve", { method: "POST", token: user.token, body: { user_code: "ZZZZ-ZZZZ" } })).status).toBe(400);
    expect((await call(deps, "/auth/device/token", { method: "POST", body: { device_code: "nope" } })).json.code).toBe("invalid_grant");
  });
});

describe("api keys", () => {
  test("a key signs in with its permission as a ceiling", async () => {
    const deps = await testDeps();
    const user = await newUser(deps);
    const created = await call(deps, "/me/api-keys", { method: "POST", token: user.token, body: { name: "ci", permission: "read" } });
    expect(created.status).toBe(201);
    expect(created.json.secret).toStartWith("envi_");
    expect(created.json.expires_at).toBeString();

    const listed = await call(deps, "/me/api-keys", { token: user.token });
    expect(listed.json).toHaveLength(1);
    expect(listed.json[0].secret).toBeUndefined();

    const session = await call(deps, "/auth/api-key", { method: "POST", body: { key: created.json.secret } });
    expect(session.status).toBe(200);
    const token = session.json.access_token;
    expect((await call(deps, "/projects", { token })).status).toBe(200);
    expect((await call(deps, "/projects", { method: "POST", token, body: { org_id: user.orgId, name: "x" } })).status).toBe(403);
    expect((await call(deps, "/me/api-keys", { method: "POST", token, body: { name: "escalate", permission: "manage" } })).status).toBe(403);

    expect((await call(deps, `/me/api-keys/${created.json.id}`, { method: "DELETE", token: user.token })).status).toBe(204);
    expect((await call(deps, "/auth/api-key", { method: "POST", body: { key: created.json.secret } })).status).toBe(401);
    expect((await call(deps, `/me/api-keys/${created.json.id}`, { method: "DELETE", token: user.token })).status).toBe(404);
  });

  test("a session from an expired api key cannot refresh, and ends", async () => {
    const deps = await testDeps();
    const user = await newUser(deps);
    const created = await call(deps, "/me/api-keys", { method: "POST", token: user.token, body: { name: "ci", permission: "read" } });
    expect(created.status).toBe(201);
    const session = await call(deps, "/auth/api-key", { method: "POST", body: { key: created.json.secret } });
    expect(session.status).toBe(200);
    const rotated = await call(deps, "/auth/refresh", { method: "POST", body: { refresh_token: session.json.refresh_token } });
    expect(rotated.status).toBe(200);
    // The key lapses: the exchanged session must not roll forward past its expiry.
    await deps.db.exec(`UPDATE api_tokens SET expires_at = now() - interval '1 second' WHERE id = $1`, [created.json.id]);
    expect((await call(deps, "/auth/refresh", { method: "POST", body: { refresh_token: rotated.json.refresh_token } })).status).toBe(401);
    expect((await call(deps, "/me", { token: rotated.json.access_token })).status).toBe(401);
  });

  test("ttl_seconds 0 never expires and bad permissions are refused", async () => {
    const deps = await testDeps();
    const user = await newUser(deps);
    const forever = await call(deps, "/me/api-keys", { method: "POST", token: user.token, body: { name: "forever", ttl_seconds: 0 } });
    expect(forever.json.expires_at).toBeNull();
    expect(forever.json.permission).toBe("read");
    expect((await call(deps, "/me/api-keys", { method: "POST", token: user.token, body: { name: "x", permission: "root" } })).status).toBe(400);
    expect((await call(deps, "/me/api-keys", { method: "POST", token: user.token, body: { name: " " } })).status).toBe(400);
  });
});

describe("environment-scoped managers", () => {
  test("a manage grant for one environment manages only that environment", async () => {
    const deps = await testDeps();
    const owner = await newUser(deps);
    const manager = await newUser(deps);
    const { project, env } = await newProject(deps, owner);
    const other = await call(deps, `/projects/${project.ID}/environments`, { method: "POST", token: owner.token, body: { name: "prod" } });
    expect(other.status).toBe(201);
    await deps.db.exec(
      `INSERT INTO access_grants (subject_user_id, project_id, environment_id, permission) VALUES ($1, $2, $3, 'manage')`,
      [manager.userId, project.ID, env.ID],
    );
    const grant = await deps.db.one(`SELECT id FROM access_grants WHERE subject_user_id = $1`, [manager.userId]);
    const pending = await call(deps, `/projects/${project.ID}/invitations`, { method: "POST", token: owner.token, body: { email: "pending@example.com" } });
    expect(pending.status).toBe(201);

    const invite = (body: object) => call(deps, `/projects/${project.ID}/invitations`, { method: "POST", token: manager.token, body });
    // Their own environment: allowed.
    expect((await invite({ email: "own-env@example.com", environment_id: env.ID })).status).toBe(201);
    // Another environment, and project-wide: refused.
    expect((await invite({ email: "other-env@example.com", environment_id: other.json.ID })).status).toBe(403);
    expect((await invite({ email: "project-wide@example.com" })).status).toBe(403);
    // Project-wide collaborator operations: refused.
    expect((await call(deps, `/projects/${project.ID}/collaborators`, { token: manager.token })).status).toBe(403);
    expect((await call(deps, `/projects/${project.ID}/invitations/${pending.json.ID}`, { method: "DELETE", token: manager.token })).status).toBe(403);
    expect((await call(deps, `/projects/${project.ID}/collaborators/${grant!.id}`, { method: "DELETE", token: manager.token })).status).toBe(403);
    // The owner is unaffected.
    expect((await call(deps, `/projects/${project.ID}/collaborators`, { token: owner.token })).status).toBe(200);
  });
});

test("a new account is counted once, and only by number", async () => {
  const deps = await testDeps();
  const calls: unknown[][] = [];
  deps.countAccount = async (...given: unknown[]) => void calls.push(given);
  const email = `counted-${crypto.randomUUID()}@example.test`;
  await provision(deps, email);
  await provision(deps, email);
  expect(calls).toEqual([[]]);
  deps.countAccount = () => Promise.reject(new Error("down"));
  expect((await provision(deps, `counted-${crypto.randomUUID()}@example.test`)).created).toBe(true);
  await deps.settle();
});
