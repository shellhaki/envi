import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { concat, newKeyPair, randomBytes, seal } from "../src/envelope";
import { call, newProject, newUser, testDeps, type TestDeps } from "./helpers";
import { passwordUser, totpFor } from "./passwords.test";

const setPhase = (deps: TestDeps, phase: string) => deps.db.exec(`UPDATE encryption_state SET phase = $1 WHERE id = 1`, [phase]);
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");
const handoff = newKeyPair();
const on = {
  enviAuth: { url: "https://auth.test", apiUrl: "https://api.auth.test", clientId: "secrets", clientSecret: "client-secret", handoffKey: b64(handoff.privateKey) },
};

// A stand-in for Envi Auth: it knows one person at a time and answers what the real one answers.
type Person = { sub: string; email: string; kek: Uint8Array };
const noProfile = (_path: string, _form: URLSearchParams) => Response.json({ username: null, picture: null });
const auth = {
  person: null as Person | null,
  nonce: "",
  changes: [] as { id: string; sealed: string }[],
  status: { active: true, sessions_valid_after: 0 },
  down: false,
  profile: noProfile,
  calls: [] as { path: string; form: URLSearchParams }[],
};
const realFetch = globalThis.fetch;
const fakeFetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input));
  if (url.origin !== "https://api.auth.test") throw new Error(`unexpected fetch ${url}`);
  if (auth.down) throw new Error("connection refused");
  expect(new Headers(init?.headers).get("Authorization")).toBe(`Basic ${btoa("secrets:client-secret")}`);
  const form = new URLSearchParams(String(init?.body));
  auth.calls.push({ path: url.pathname, form });
  if (url.pathname === "/account-status") return Response.json(auth.status);
  if (url.pathname.startsWith("/profile")) return auth.profile(url.pathname, form);
  if (url.pathname !== "/token") return Response.json({ ok: true });
  if (form.get("code") !== "good") return Response.json({ error: "invalid_grant" }, { status: 400 });
  const { sub, email, kek } = auth.person!;
  const claims = { iss: "https://auth.test", aud: "secrets", exp: Date.now() / 1000 + 600, nonce: auth.nonce, sub, email, email_verified: true };
  return Response.json({
    id_token: `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.x`, refresh_token: "auth-refresh",
    sealed_kek: b64(await seal(handoff.publicKey, kek, `handoff|secrets|${email}`)),
    ...(auth.changes.length ? { key_changes: auth.changes } : {}),
  });
};

beforeEach(() => {
  globalThis.fetch = fakeFetch as typeof fetch;
  Object.assign(auth, { person: null, nonce: "", changes: [], status: { active: true, sessions_valid_after: 0 }, down: false, profile: noProfile, calls: [] });
});
afterEach(async () => setPhase(await testDeps(), "master"));
afterAll(() => void (globalThis.fetch = realFetch));

const person = (email: string, kek: Uint8Array = randomBytes(32), sub: string = crypto.randomUUID()): Person => ({ email, kek, sub });
const post = (deps: TestDeps, path: string, body: object, token?: string) => call(deps, path, { method: "POST", body, token });

async function start(deps: TestDeps, body: object = { next: "/dashboard" }) {
  const started = await post(deps, "/auth/envi/start", body);
  expect(started.status).toBe(200);
  const url = new URL(started.json.url);
  auth.nonce = url.searchParams.get("nonce")!;
  return { url, state: started.json.state as string };
}

async function signIn(deps: TestDeps, who: Person, extra: object = {}) {
  auth.person = who;
  const { state } = await start(deps);
  return post(deps, "/auth/envi/finish", { code: "good", state, ...extra });
}

// turnOn hands an instance with old-style accounts over to Envi Auth.
const turnOn = (deps: TestDeps): TestDeps => ({ ...deps, config: { ...deps.config, ...on } });
const me = async (deps: TestDeps, token: string) => (await call(deps, "/me", { token })).json;

describe("sign in with Envi Auth", () => {
  test("is off without its settings", async () => {
    const deps = await testDeps();
    for (const step of ["start", "finish", "step"]) expect((await post(deps, `/auth/envi/${step}`, {})).status).toBe(404);
    expect((await call(deps, "/instance")).json.auth).toBeUndefined();
    expect((await post(deps, "/auth/start", { email: "a@example.com" })).status).toBe(200);
  });

  test("start asks for the password, with PKCE, and returns only to the dashboard or Vault", async () => {
    const deps = await testDeps({ ...on, vaultUrl: "https://vault.envi.test" });
    const { url } = await start(deps, { next: "/x", origin: "https://evil.test" });
    expect(url.origin + url.pathname).toBe("https://auth.test/authorize");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: "secrets", response_type: "code", prompt: "login", code_challenge_method: "S256", redirect_uri: "https://envi.test/api/auth/envi/callback",
    });
    expect((await start(deps, { next: "/x", origin: "https://vault.envi.test" })).url.searchParams.get("redirect_uri")).toBe("https://vault.envi.test/api/auth/envi/callback");
    expect((await call(deps, "/instance")).json.auth).toBe("https://auth.test");
  });

  test("someone new gets an account, a key and values that open again next time", async () => {
    const deps = await testDeps(on);
    const who = person(`new-${crypto.randomUUID()}@example.com`);
    const first = await signIn(deps, who);
    expect(first.status).toBe(200);
    expect(first.json).toMatchObject({ next: "/dashboard", auth_token: "auth-refresh" });
    const account = await me(deps, first.json.access_token);
    expect(account).toMatchObject({ Email: who.email, KeyInSession: true, HasRecoveryKey: false });

    const { env } = await newProject(deps, { token: first.json.access_token, orgId: account.OrganizationID });
    expect((await call(deps, `/environments/${env.ID}/secrets`, { method: "PUT", token: first.json.access_token, body: { API_KEY: "kept" } })).status).toBeLessThan(300);

    expect((await post(deps, "/me/recovery-key", {}, first.json.access_token)).json.recovery_key).toBeString();
    const again = await signIn(deps, who);
    expect(await me(deps, again.json.access_token)).toMatchObject({ ID: account.ID, KeyInSession: true, HasRecoveryKey: true });
    expect((await call(deps, `/environments/${env.ID}/secrets`, { token: again.json.access_token })).text).toContain("kept");
  });

  test("an account from before keeps its id and key, linked by its checked email", async () => {
    const old = await testDeps();
    const user = await passwordUser(old);
    const deps = turnOn(old);
    const done = await signIn(deps, person(user.email, Buffer.from(user.kek, "base64url")));
    expect(await me(deps, done.json.access_token)).toMatchObject({ ID: user.userId, KeyInSession: true, HasRecoveryKey: true });

    // Another Auth person can never take a linked account.
    expect((await signIn(deps, person(user.email))).status).toBe(403);
  });

  test("a sign-in finishes once, and only with its own state, code and nonce", async () => {
    const deps = await testDeps(on);
    auth.person = person(`once-${crypto.randomUUID()}@example.com`);
    expect((await post(deps, "/auth/envi/finish", { code: "good", state: "made-up" })).status).toBe(401);
    const bad = await start(deps);
    expect((await post(deps, "/auth/envi/finish", { code: "bad", state: bad.state })).status).toBe(401);
    const other = await start(deps);
    auth.nonce = "someone-elses";
    expect((await post(deps, "/auth/envi/finish", { code: "good", state: other.state })).status).toBe(403);
    const { state } = await start(deps);
    expect((await post(deps, "/auth/envi/finish", { code: "good", state })).status).toBe(200);
    expect((await post(deps, "/auth/envi/finish", { code: "good", state })).status).toBe(401);
  });

  test("two-step sign-in still asks for the authenticator, and gives no tokens before it", async () => {
    const old = await testDeps();
    const user = await passwordUser(old);
    const totp = await totpFor(old, user.token);
    const deps = turnOn(old);
    const waiting = await signIn(deps, person(user.email, Buffer.from(user.kek, "base64url")));
    expect(waiting.json).toMatchObject({ next_step: "totp" });
    expect(waiting.json.access_token).toBeUndefined();
    deps.now = () => new Date();
    const wrong = await post(deps, "/auth/envi/step", { challenge: waiting.json.challenge, code: "000000" });
    expect(wrong.status).toBe(403);
    // start_over can't skip the authenticator.
    expect((await post(deps, "/auth/envi/step", { challenge: waiting.json.challenge, code: "000000", start_over: true })).status).toBe(403);
    const code = await totp.next();
    deps.now = old.now;
    const done = await post(deps, "/auth/envi/step", { challenge: waiting.json.challenge, code });
    expect(done.status).toBe(200);
    expect(await me(deps, done.json.access_token)).toMatchObject({ ID: user.userId, KeyInSession: true, TwoFactor: true });
    expect((await post(deps, "/auth/envi/step", { challenge: waiting.json.challenge, code: await totp.next() })).status).toBe(401);
  });

  test("the recovery key gets past a lost phone and a forgotten password together", async () => {
    const old = await testDeps();
    const user = await passwordUser(old);
    await totpFor(old, user.token);
    const deps = turnOn(old);
    const who = person(user.email);
    const waiting = await signIn(deps, who);
    const done = await post(deps, "/auth/envi/step", { challenge: waiting.json.challenge, code: user.recoveryKey });
    expect(done.json.used_recovery_code).toBe(true);
    expect(await me(deps, done.json.access_token)).toMatchObject({ KeyInSession: true, TwoFactor: false });
    expect((await signIn(deps, who)).json.access_token).toBeString();
  });

  test("after a password reset, the recovery key opens the account and the new password works from then on", async () => {
    const old = await testDeps();
    const user = await passwordUser(old);
    const deps = turnOn(old);
    const who = person(user.email);
    const waiting = await signIn(deps, who);
    expect(waiting.json).toMatchObject({ next_step: "recovery" });
    expect((await post(deps, "/auth/envi/step", { challenge: waiting.json.challenge, code: "AAAA-BBBB" })).status).toBe(403);
    expect((await post(deps, "/auth/envi/step", { challenge: waiting.json.challenge, code: user.recoveryKey })).status).toBe(200);
    expect((await signIn(deps, who)).json.access_token).toBeString();
  });

  test("someone who never chose a password isn't asked for a recovery key, and keeps their values", async () => {
    const old = await testDeps();
    const user = await passwordUser(old);
    await setPhase(old, "escrow");
    const { env } = await newProject(old, { token: user.token, orgId: (await me(old, user.token)).OrganizationID });
    expect((await call(old, `/environments/${env.ID}/secrets`, { method: "PUT", token: user.token, body: { API_KEY: "kept" } })).status).toBeLessThan(300);
    await old.db.exec(`UPDATE users SET password_is_default = true WHERE id = $1`, [user.userId]);

    const deps = turnOn(old);
    const who = person(user.email);
    const done = await signIn(deps, who);
    expect(await me(deps, done.json.access_token)).toMatchObject({ ID: user.userId, KeyInSession: true, HasRecoveryKey: false, DefaultPassword: false });
    expect((await call(deps, `/environments/${env.ID}/secrets`, { token: done.json.access_token })).text).toContain("kept");
    expect((await call(deps, "/me", { token: user.token })).status).toBe(401);

    // Only once: the next reset needs the recovery key, like everyone else's.
    expect((await signIn(deps, who)).json.access_token).toBeString();
    expect((await signIn(deps, { ...who, kek: randomBytes(32) })).json).toMatchObject({ next_step: "recovery" });
  });

  test("without the server's copy of the data keys, a password we made still asks before giving up the old key", async () => {
    const old = await testDeps();
    const user = await passwordUser(old);
    await setPhase(old, "keys");
    await old.db.exec(`UPDATE users SET password_is_default = true WHERE id = $1`, [user.userId]);
    expect((await signIn(turnOn(old), person(user.email))).json).toMatchObject({ next_step: "recovery" });
  });

  test("starting over makes a new key and ends sessions holding the old one", async () => {
    const old = await testDeps();
    const user = await passwordUser(old);
    const deps = turnOn(old);
    const waiting = await signIn(deps, person(user.email));
    const done = await post(deps, "/auth/envi/step", { challenge: waiting.json.challenge, start_over: true });
    expect(await me(deps, done.json.access_token)).toMatchObject({ ID: user.userId, KeyInSession: true, HasRecoveryKey: false });
    expect((await call(deps, "/me", { token: user.token })).status).toBe(401);
  });

  test("passwords changed at Auth carry over, in order, and are acknowledged", async () => {
    const old = await testDeps();
    const user = await passwordUser(old);
    const deps = turnOn(old);
    const [first, second, third] = [Buffer.from(user.kek, "base64url"), randomBytes(32), randomBytes(32)];
    const box = async (id: string, from: Uint8Array, to: Uint8Array) => ({ id, sealed: b64(await seal(handoff.publicKey, concat(from, to), `key-change|secrets|${user.email}`)) });
    auth.changes = [await box("one", first, second), await box("two", second, third)];
    const who = person(user.email, third);
    expect((await signIn(deps, who)).json.access_token).toBeString();
    expect(auth.calls.find((c) => c.path === "/key-changes/ack")!.form.getAll("id")).toEqual(["one", "two"]);
    auth.changes = [];
    expect((await signIn(deps, who)).json.access_token).toBeString();
  });

  test("the old ways in are closed", async () => {
    const deps = await testDeps(on);
    const user = await newUser(deps);
    const paths = ["start", "sign-up", "sign-up/verify", "sign-up/totp", "request-otp", "verify-otp", "verify-totp", "password-login",
      "github/start", "github/callback", "password-setup", "password-setup/new-link", "recover/start", "recover"];
    for (const path of paths) {
      const reply = await post(deps, `/auth/${path}`, { email: user.email });
      expect([path, reply.status, reply.json.code]).toEqual([path, 410, "use_envi_auth"]);
    }
    expect((await post(deps, "/me/password", {}, user.token)).status).toBe(410);
    expect(deps.mailer.sent.filter((m) => m.subject === "Envi login code")).toEqual([]);
  });

  test("signing out everywhere at Auth, or a disabled account, ends sessions at their next refresh", async () => {
    const deps = await testDeps(on);
    const who = person(`ends-${crypto.randomUUID()}@example.com`);
    const refresh = async (token: string) => post(deps, "/auth/refresh", { refresh_token: token });
    const one = await refresh((await signIn(deps, who)).json.refresh_token);
    expect(one.status).toBe(200);
    auth.status = { active: true, sessions_valid_after: Math.floor(Date.now() / 1000) + 5 };
    expect((await refresh(one.json.refresh_token)).status).toBe(401);

    auth.status = { active: false, sessions_valid_after: 0 };
    expect((await refresh((await signIn(deps, who)).json.refresh_token)).status).toBe(401);

    // An outage at Auth signs nobody out.
    auth.down = false;
    const live = await signIn(deps, who);
    auth.down = true;
    expect((await refresh(live.json.refresh_token)).status).toBe(200);
  });

  test("a disabled account's API keys stop; signing out everywhere leaves them working", async () => {
    const deps = await testDeps(on);
    const { json } = await signIn(deps, person(`keys-${crypto.randomUUID()}@example.com`));
    const made = await post(deps, "/me/api-keys", { name: "ci", permission: "read" }, json.access_token);
    const key = made.json.key ?? made.json.secret ?? made.json.token;
    expect(key).toBeString();
    auth.status = { active: true, sessions_valid_after: Math.floor(Date.now() / 1000) + 5 };
    const session = await post(deps, "/auth/api-key", { key });
    expect(session.status).toBe(200);
    expect((await post(deps, "/auth/refresh", { refresh_token: session.json.refresh_token })).status).toBe(200);
    auth.status = { active: false, sessions_valid_after: 0 };
    expect((await post(deps, "/auth/api-key", { key })).status).toBe(401);
  });

  test("the account shows its username and picture from Auth, and changes them there", async () => {
    const deps = await testDeps(on);
    const who = person(`profile-${crypto.randomUUID()}@example.com`);
    const kept = { username: "ada", picture: null as string | null };
    auth.profile = (path, form) => {
      expect(form.get("sub")).toBe(who.sub);
      if (form.get("username") === "taken") return Response.json({ error: "username_taken", error_description: "That username is taken." }, { status: 409 });
      if (path === "/profile/username") kept.username = form.get("username")!;
      if (path === "/profile/picture") kept.picture = form.get("picture") ? "https://auth.test/pictures/1" : null;
      return Response.json(kept);
    };
    const token = (await signIn(deps, who)).json.access_token;
    const change = (method: string, path: string, body?: object, by = token) => call(deps, path, { method, body, token: by });
    expect(await me(deps, token)).toMatchObject({ Username: "ada", Picture: null });
    expect((await me(deps, token)).auth_id).toBeUndefined();
    const asked = () => auth.calls.filter((c) => c.path === "/profile").length;
    expect(asked()).toBe(1); // the second read was kept

    expect((await change("PUT", "/me/username", { username: "ada_l" })).status).toBe(204);
    expect((await change("PUT", "/me/picture", { picture: "aGk" })).status).toBe(204);
    expect(await me(deps, token)).toMatchObject({ Username: "ada_l", Picture: "https://auth.test/pictures/1" });
    expect((await change("DELETE", "/me/picture")).status).toBe(204);
    expect((await me(deps, token)).Picture).toBeNull();

    const taken = await change("PUT", "/me/username", { username: "taken" });
    expect([taken.status, taken.json]).toEqual([409, { code: "username_taken", error: "That username is taken." }]);
    expect((await change("PUT", "/me/picture", {})).status).toBe(400);
    expect((await change("PUT", "/me/picture", { picture: "a".repeat(1_000_001) })).status).toBe(413);

    // An API key can't change who someone appears to be.
    const made = await post(deps, "/me/api-keys", { name: "ci", permission: "read" }, token);
    const session = await post(deps, "/auth/api-key", { key: made.json.key ?? made.json.secret ?? made.json.token });
    expect((await change("PUT", "/me/username", { username: "bot" }, session.json.access_token)).status).toBe(403);
  });

  test("the account still loads while Auth is down, and accounts without Envi Auth have no profile to change", async () => {
    const deps = await testDeps(on);
    const { json } = await signIn(deps, person(`quiet-${crypto.randomUUID()}@example.com`));
    auth.down = true;
    expect(await me(deps, json.access_token)).toMatchObject({ Username: null, Picture: null, KeyInSession: true });
    expect((await call(deps, "/me/username", { method: "PUT", token: json.access_token, body: { username: "ada" } })).status).toBe(503);
    const plain = await testDeps();
    expect((await call(plain, "/me/username", { method: "PUT", token: (await newUser(plain)).token, body: { username: "ada" } })).status).toBe(404);
  });

  test("signing out ends the Auth session too", async () => {
    const deps = await testDeps(on);
    const { json } = await signIn(deps, person(`out-${crypto.randomUUID()}@example.com`));
    expect((await post(deps, "/auth/logout", { refresh_token: json.refresh_token, auth_token: json.auth_token })).status).toBe(204);
    expect(Object.fromEntries(auth.calls.at(-1)!.form)).toEqual({ token: "auth-refresh", session: "1" });
  });
});
