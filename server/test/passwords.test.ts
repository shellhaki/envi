import { describe, expect, test } from "bun:test";
import { createSetupToken, derivePasswordKeys, newDefaultPassword, storePassword } from "../src/services/passwords";
import { createUserKeys } from "../src/services/keys";
import { fromBase32 } from "../src/services/keys";
import { hotp } from "../src/services/twoFactor";
import { call, newUser, testDeps, type TestDeps } from "./helpers";

const key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
const salt = () => Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url");
const kdf = { kdf_memory: 65536, kdf_passes: 3, kdf_parallelism: 1 };

// A person who set a password in Settings. The device's Argon2id output is stood in for by random keys:
// the server only ever sees the auth key and the KEK.
export async function passwordUser(deps: TestDeps) {
  const user = await newUser(deps);
  const authKey = key();
  const kek = key();
  const s = salt();
  const set = await call(deps, "/me/password", { method: "POST", token: user.token, body: { salt: s, ...kdf, auth_key: authKey, kek, current_auth_key: "", current_kek: "" } });
  expect(set.status).toBe(200);
  return { ...user, authKey, kek, salt: s, recoveryKey: set.json.recovery_key as string, token: set.json.access_token as string, refresh: set.json.refresh_token as string };
}

// signIn runs password, then email code, then (when asked for) the authenticator code.
export async function signIn(deps: TestDeps, email: string, authKey: string, kek: string, totp?: () => Promise<string>, extra: Record<string, unknown> = {}) {
  const started = await call(deps, "/auth/sign-in", { method: "POST", body: { email, auth_key: authKey } });
  if (started.status !== 200) return started;
  const code = deps.mailer.codeFor(email);
  const verified = await call(deps, "/auth/sign-in/verify", { method: "POST", body: { challenge: started.json.challenge, code, kek, ...extra } });
  if (verified.json?.next !== "totp" || !totp) return verified;
  return call(deps, "/auth/sign-in/totp", { method: "POST", body: { challenge: started.json.challenge, code: await totp(), kek, ...extra } });
}

async function totpFor(deps: TestDeps, token: string) {
  const started = await call(deps, "/me/totp/start", { method: "POST", token });
  expect(started.status).toBe(200);
  expect(started.json.uri).toStartWith("otpauth://totp/Envi%3A");
  const secret = fromBase32(started.json.secret)!;
  // Each call moves the clock on 30 seconds and gives that step's code, as a person waiting for the next
  // code would.
  let now = Date.now();
  const next = () => {
    now += 30_000;
    deps.now = () => new Date(now);
    return hotp(secret, Math.floor(now / 30_000));
  };
  const confirmed = await call(deps, "/me/totp/confirm", { method: "POST", token, body: { code: await next() } });
  expect(confirmed.status).toBe(200);
  return { next, recoveryCodes: confirmed.json.recovery_codes as string[] };
}

describe("account passwords", () => {
  test("every Envi Cloud instance has them; a users-file instance doesn't", async () => {
    const deps = await testDeps();
    expect((await call(deps, "/instance")).json.passwords).toBe(true);
    const instance = { ...deps, users: { read: async () => [] } as never };
    expect((await call(instance, "/auth/prelogin", { method: "POST", body: { email: "a@b.co" } })).status).toBe(404);
  });

  test("a first password makes a key pair, a recovery key and a session holding the key", async () => {
    const deps = await testDeps();
    const user = await newUser(deps);
    expect((await call(deps, "/me", { token: user.token })).json).toMatchObject({ PasswordSet: false, KeyInSession: false });
    const p = await passwordUser(deps);
    expect(p.recoveryKey).toMatch(/^([A-Z2-7]{4}-){12}[A-Z2-7]{4}$/);
    expect((await call(deps, "/me", { token: p.token })).json).toMatchObject({ PasswordSet: true, KeyInSession: true, TwoFactor: false });
  });

  test("password, then the emailed code, signs in with the key", async () => {
    const deps = await testDeps();
    const p = await passwordUser(deps);
    const pre = await call(deps, "/auth/prelogin", { method: "POST", body: { email: p.email.toUpperCase() } });
    expect(pre.json).toEqual({ salt: p.salt, kdf: { memory: 65536, passes: 3, parallelism: 1 } });

    const started = await call(deps, "/auth/sign-in", { method: "POST", body: { email: p.email, auth_key: p.authKey } });
    expect(started.json.next).toBe("email_code");
    const code = deps.mailer.codeFor(p.email);
    const done = await call(deps, "/auth/sign-in/verify", { method: "POST", body: { challenge: started.json.challenge, code, kek: p.kek } });
    expect(done.status).toBe(200);
    expect(done.json.two_factor).toBe(false);
    expect((await call(deps, "/me", { token: done.json.access_token })).json.KeyInSession).toBe(true);
    // A challenge works once.
    expect((await call(deps, "/auth/sign-in/verify", { method: "POST", body: { challenge: started.json.challenge, code, kek: p.kek } })).status).toBe(401);
  });

  test("a wrong KEK is refused before the code is spent", async () => {
    const deps = await testDeps();
    const p = await passwordUser(deps);
    const started = await call(deps, "/auth/sign-in", { method: "POST", body: { email: p.email, auth_key: p.authKey } });
    const code = deps.mailer.codeFor(p.email);
    expect((await call(deps, "/auth/sign-in/verify", { method: "POST", body: { challenge: started.json.challenge, code, kek: key() } })).status).toBe(401);
    expect((await call(deps, "/auth/sign-in/verify", { method: "POST", body: { challenge: started.json.challenge, code, kek: p.kek } })).status).toBe(200);
  });

  test("a wrong password sends no code", async () => {
    const deps = await testDeps();
    const p = await passwordUser(deps);
    const before = deps.mailer.sent.length;
    const r = await call(deps, "/auth/sign-in", { method: "POST", body: { email: p.email, auth_key: key() } });
    expect(r.status).toBe(401);
    expect(r.json.error).toBe("wrong email or password");
    expect(deps.mailer.sent.length).toBe(before);
    expect((await call(deps, "/auth/sign-in", { method: "POST", body: { email: "nobody@example.com", auth_key: key() } })).json.error).toBe("wrong email or password");
  });

  test("the email code alone no longer signs in someone with a password", async () => {
    const deps = await testDeps();
    const p = await passwordUser(deps);
    await call(deps, "/auth/request-otp", { method: "POST", body: { email: p.email } });
    const r = await call(deps, "/auth/verify-otp", { method: "POST", body: { email: p.email, code: deps.mailer.codeFor(p.email) } });
    expect(r.status).toBe(409);
    expect(r.json.code).toBe("password_required");

    const other = await newUser(deps);
    await call(deps, "/auth/request-otp", { method: "POST", body: { email: other.email } });
    expect((await call(deps, "/auth/verify-otp", { method: "POST", body: { email: other.email, code: deps.mailer.codeFor(other.email) } })).status).toBe(200);
  });

  test("a code sent for one sign-in can't finish another person's", async () => {
    const deps = await testDeps();
    const p = await passwordUser(deps);
    const started = await call(deps, "/auth/sign-in", { method: "POST", body: { email: p.email, auth_key: p.authKey } });
    const other = await newUser(deps);
    await call(deps, "/auth/request-otp", { method: "POST", body: { email: other.email } });
    const r = await call(deps, "/auth/sign-in/verify", { method: "POST", body: { challenge: started.json.challenge, code: deps.mailer.codeFor(other.email), kek: p.kek } });
    expect(r.status).toBe(401);
  });

  test("an unknown email gets a steady made-up salt", async () => {
    const deps = await testDeps();
    const a = await call(deps, "/auth/prelogin", { method: "POST", body: { email: "ghost@example.com" } });
    const b = await call(deps, "/auth/prelogin", { method: "POST", body: { email: "ghost@example.com" } });
    const c = await call(deps, "/auth/prelogin", { method: "POST", body: { email: "other@example.com" } });
    expect(a.json).toEqual(b.json);
    expect(a.json.salt).not.toBe(c.json.salt);
    expect(Buffer.from(a.json.salt, "base64url").length).toBe(16);
  });

  test("changing a password needs the current auth key and KEK, and keeps the key pair", async () => {
    const deps = await testDeps();
    const p = await passwordUser(deps);
    const newAuth = key();
    const newKek = key();
    const change = (current: string, currentKek: string) => call(deps, "/me/password", {
      method: "POST", token: p.token, body: { salt: salt(), ...kdf, auth_key: newAuth, kek: newKek, current_auth_key: current, current_kek: currentKek },
    });
    expect((await change(key(), p.kek)).status).toBe(403);
    expect((await change("", "")).status).toBe(403);
    expect((await change(p.authKey, key())).status).toBe(403);
    const ok = await change(p.authKey, p.kek);
    expect(ok.status).toBe(200);
    expect(ok.json.recovery_key).toBeUndefined();
    const again = await signIn(deps, p.email, newAuth, newKek);
    expect(again.status).toBe(200);
    expect((await call(deps, "/me", { token: again.json.access_token })).json.KeyInSession).toBe(true);
  });

  test("weak settings and malformed values are refused", async () => {
    const deps = await testDeps();
    const user = await newUser(deps);
    const set = (body: object) => call(deps, "/me/password", { method: "POST", token: user.token, body: { salt: salt(), ...kdf, auth_key: key(), kek: key(), current_auth_key: "", current_kek: "", ...body } });
    expect((await set({ kdf_memory: 1024 })).status).toBe(400);
    expect((await set({ kdf_passes: 1 })).status).toBe(400);
    expect((await set({ kdf_memory: 65536.5 })).status).toBe(400);
    expect((await set({ salt: "short" })).status).toBe(400);
    expect((await set({ auth_key: "not base64!" })).status).toBe(400);
    expect((await set({ kek: "" })).status).toBe(400);
  });

  test("guessing is cut off", async () => {
    const deps = await testDeps();
    const p = await passwordUser(deps);
    for (let i = 0; i < 10; i++) await call(deps, "/auth/sign-in", { method: "POST", body: { email: p.email, auth_key: key() } });
    expect((await call(deps, "/auth/sign-in", { method: "POST", body: { email: p.email, auth_key: p.authKey } })).status).toBe(429);
  });
});

describe("two-step sign-in", () => {
  test("needs a session holding the key to set up", async () => {
    const deps = await testDeps();
    const user = await newUser(deps);
    expect((await call(deps, "/me/totp/start", { method: "POST", token: user.token })).json.code).toBe("password_session_required");
  });

  test("once on, sign-in asks for the authenticator code after the email code", async () => {
    const deps = await testDeps();
    const p = await passwordUser(deps);
    const { next, recoveryCodes } = await totpFor(deps, p.token);
    expect(recoveryCodes).toHaveLength(10);
    expect(recoveryCodes[0]).toMatch(/^[a-z2-7]{5}-[a-z2-7]{5}$/);
    expect((await call(deps, "/me", { token: p.token })).json.TwoFactor).toBe(true);

    const half = await signIn(deps, p.email, p.authKey, p.kek);
    expect(half.json).toEqual({ challenge: expect.any(String), next: "totp" });
    expect(half.json.access_token).toBeUndefined();
    const wrong = await call(deps, "/auth/sign-in/totp", { method: "POST", body: { challenge: half.json.challenge, code: "000000", kek: p.kek } });
    expect(wrong.status).toBe(401);
    const code = await next();
    const done = await call(deps, "/auth/sign-in/totp", { method: "POST", body: { challenge: half.json.challenge, code, kek: p.kek } });
    expect(done.status).toBe(200);
    expect(done.json.two_factor).toBe(true);

    // The same code can't be used twice.
    const again = await signIn(deps, p.email, p.authKey, p.kek);
    expect((await call(deps, "/auth/sign-in/totp", { method: "POST", body: { challenge: again.json.challenge, code, kek: p.kek } })).status).toBe(401);
  });

  test("a recovery code signs in once and turns two-step sign-in off", async () => {
    const deps = await testDeps();
    const p = await passwordUser(deps);
    const { recoveryCodes } = await totpFor(deps, p.token);
    const half = await signIn(deps, p.email, p.authKey, p.kek);
    const done = await call(deps, "/auth/sign-in/totp", { method: "POST", body: { challenge: half.json.challenge, code: recoveryCodes[3].toUpperCase(), kek: p.kek } });
    expect(done.status).toBe(200);
    expect(done.json.used_recovery_code).toBe(true);
    expect((await call(deps, "/me", { token: done.json.access_token })).json.TwoFactor).toBe(false);
    expect((await signIn(deps, p.email, p.authKey, p.kek)).json.access_token).toBeString();
  });

  test("turning it off needs a current code", async () => {
    const deps = await testDeps();
    const p = await passwordUser(deps);
    const { next } = await totpFor(deps, p.token);
    expect((await call(deps, "/me/totp/disable", { method: "POST", token: p.token, body: { code: "123456" } })).status).toBe(403);
    expect((await call(deps, "/me/totp/disable", { method: "POST", token: p.token, body: { code: await next() } })).status).toBe(204);
    expect((await call(deps, "/me", { token: p.token })).json.TwoFactor).toBe(false);
  });

  test("a remembered device skips the authenticator code, only while the setting is on", async () => {
    const deps = await testDeps();
    const p = await passwordUser(deps);
    const { next } = await totpFor(deps, p.token);
    // Off by default: no device token even when asked.
    let done = await signIn(deps, p.email, p.authKey, p.kek, next, { remember_device: true });
    expect(done.json.device_token).toBeUndefined();

    expect((await call(deps, "/me/security", { method: "PUT", token: p.token, body: { remember_devices: true } })).status).toBe(204);
    done = await signIn(deps, p.email, p.authKey, p.kek, next, { remember_device: true });
    const device = done.json.device_token as string;
    expect(device).toBeString();
    const skipped = await signIn(deps, p.email, p.authKey, p.kek, undefined, { device_token: device });
    expect(skipped.json.access_token).toBeString();
    // The email code is still asked for: a remembered device skips only the authenticator.
    expect(deps.mailer.codeFor(p.email)).toMatch(/^\d{6}$/);

    await call(deps, "/me/security", { method: "PUT", token: p.token, body: { remember_devices: false } });
    expect((await signIn(deps, p.email, p.authKey, p.kek, undefined, { device_token: device })).json.next).toBe("totp");
  });
});

describe("set-password links", () => {
  const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");

  // As the re-encryption script leaves someone: a default password, a key pair under it, a link.
  async function defaultPasswordUser(deps: TestDeps) {
    const user = await newUser(deps);
    const { password, next } = await newDefaultPassword();
    await createUserKeys(deps.db, user.userId, Buffer.from(next.kek, "base64url"));
    await storePassword(deps.db, user.userId, next, true);
    const setupToken = await createSetupToken(deps.db, user.userId, password);
    return { ...user, password, setupToken };
  }

  // keysOf derives a password's keys the way a device does, from the salt the server hands out.
  async function keysOf(deps: TestDeps, email: string, password: string) {
    const pre = await call(deps, "/auth/prelogin", { method: "POST", body: { email } });
    const keys = await derivePasswordKeys(password, Buffer.from(pre.json.salt, "base64url"), pre.json.kdf);
    return { authKey: b64(keys.authKey), kek: b64(keys.kek) };
  }

  const ownPassword = () => ({ salt: salt(), ...kdf, auth_key: key(), kek: key(), current_auth_key: "", current_kek: "" });

  test("the link shows the default password once; signed in with it, the person chooses their own", async () => {
    const deps = await testDeps();
    const u = await defaultPasswordUser(deps);
    const opened = await call(deps, "/auth/password-setup", { method: "POST", body: { token: u.setupToken } });
    expect(opened.status).toBe(200);
    expect(opened.json).toEqual({ email: u.email, password: u.password });
    expect((await call(deps, "/auth/password-setup", { method: "POST", body: { token: u.setupToken } })).status).toBe(401);

    const old = await keysOf(deps, u.email, u.password);
    const session = await signIn(deps, u.email, old.authKey, old.kek);
    expect((await call(deps, "/me", { token: session.json.access_token })).json).toMatchObject({ DefaultPassword: true, KeyInSession: true });
    // The session's key stands in for the current password, which the person just typed.
    const own = ownPassword();
    const set = await call(deps, "/me/password", { method: "POST", token: session.json.access_token, body: own });
    expect(set.status).toBe(200);
    expect(set.json.recovery_key).toBeString();
    expect((await call(deps, "/me", { token: set.json.access_token })).json).toMatchObject({ DefaultPassword: false, KeyInSession: true });
    expect((await signIn(deps, u.email, old.authKey, old.kek)).status).toBe(401);
    expect((await signIn(deps, u.email, own.auth_key, own.kek)).status).toBe(200);
    // From now on, changing it needs the current password again.
    expect((await call(deps, "/me/password", { method: "POST", token: set.json.access_token, body: ownPassword() })).status).toBe(403);
  });

  test("a link opened after the person chose their own password shows nothing", async () => {
    const deps = await testDeps();
    const u = await defaultPasswordUser(deps);
    const spare = await createSetupToken(deps.db, u.userId, u.password);
    const old = await keysOf(deps, u.email, u.password);
    const session = await signIn(deps, u.email, old.authKey, old.kek);
    expect((await call(deps, "/me/password", { method: "POST", token: session.json.access_token, body: ownPassword() })).status).toBe(200);
    for (const token of [u.setupToken, spare]) {
      expect((await call(deps, "/auth/password-setup", { method: "POST", body: { token } })).status).toBe(401);
    }
  });

  test("a new link goes only to someone without their own password, and opening it makes a default password", async () => {
    const deps = await testDeps();
    const u = await defaultPasswordUser(deps);
    const p = await passwordUser(deps);
    const plain = await newUser(deps);
    const before = deps.mailer.sent.length;
    expect((await call(deps, "/auth/password-setup/new-link", { method: "POST", body: { email: p.email } })).status).toBe(202);
    expect((await call(deps, "/auth/password-setup/new-link", { method: "POST", body: { email: "nobody@example.com" } })).status).toBe(202);
    expect(deps.mailer.sent.length).toBe(before);

    for (const person of [u, plain]) {
      expect((await call(deps, "/auth/password-setup/new-link", { method: "POST", body: { email: person.email } })).status).toBe(202);
      const mail = deps.mailer.sent.at(-1)!;
      expect(mail.to).toBe(person.email);
      // Asking changes nothing: the old password still works until the link is opened.
      const token = mail.text.match(/set-password#([0-9a-f]{64})\s/)![1];
      const opened = await call(deps, "/auth/password-setup", { method: "POST", body: { token } });
      expect(opened.status).toBe(200);
      expect(opened.json.password).toHaveLength(32);
      expect((await call(deps, "/me", { token: person.token })).status).toBe(401);
      const keys = await keysOf(deps, person.email, opened.json.password);
      const session = await signIn(deps, person.email, keys.authKey, keys.kek);
      expect((await call(deps, "/me", { token: session.json.access_token })).json).toMatchObject({ DefaultPassword: true, KeyInSession: true });
    }
    // The first link died with the new one's opening.
    expect((await call(deps, "/auth/password-setup", { method: "POST", body: { token: u.setupToken } })).status).toBe(401);
  });
});

describe("forgotten passwords", () => {
  async function reset(deps: TestDeps, email: string, extra: Record<string, unknown>) {
    await call(deps, "/auth/recover/start", { method: "POST", body: { email } });
    const authKey = key(), kek = key();
    const r = await call(deps, "/auth/recover", {
      method: "POST", body: { email, code: deps.mailer.codeFor(email), salt: salt(), ...kdf, auth_key: authKey, kek, recovery_key: "", two_factor_code: "", ...extra },
    });
    return { r, authKey, kek };
  }

  test("with the recovery key, the key pair survives and all sessions end", async () => {
    const deps = await testDeps();
    const p = await passwordUser(deps);
    const { r, authKey, kek } = await reset(deps, p.email, { recovery_key: p.recoveryKey.toLowerCase().replaceAll("-", " ") });
    expect(r.status).toBe(200);
    expect(r.json.recovery_key).not.toBe(p.recoveryKey);
    expect((await call(deps, "/me", { token: p.token })).status).toBe(401);
    expect((await signIn(deps, p.email, authKey, kek)).status).toBe(200);
  });

  test("a wrong recovery key is refused; none at all makes a new key pair", async () => {
    const deps = await testDeps();
    const p = await passwordUser(deps);
    expect((await reset(deps, p.email, { recovery_key: "AAAA-BBBB" })).r.status).toBe(403);
    const { r } = await reset(deps, p.email, {});
    expect(r.status).toBe(200);
  });

  test("with two-step sign-in on, a code from the authenticator or a recovery code is needed", async () => {
    const deps = await testDeps();
    const p = await passwordUser(deps);
    const { next, recoveryCodes } = await totpFor(deps, p.token);
    expect((await reset(deps, p.email, { recovery_key: p.recoveryKey })).r.status).toBe(403);
    expect((await reset(deps, p.email, { two_factor_code: await next() })).r.status).toBe(403);
    expect((await reset(deps, p.email, { recovery_key: p.recoveryKey, two_factor_code: await next() })).r.status).toBe(200);
    expect((await reset(deps, p.email, { two_factor_code: recoveryCodes[0] })).r.status).toBe(200);
  });

  test("someone without a password gets no code", async () => {
    const deps = await testDeps();
    const user = await newUser(deps);
    const before = deps.mailer.sent.length;
    expect((await call(deps, "/auth/recover/start", { method: "POST", body: { email: user.email } })).status).toBe(202);
    expect(deps.mailer.sent.length).toBe(before);
  });
});
