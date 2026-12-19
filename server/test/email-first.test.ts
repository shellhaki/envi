import { describe, expect, test } from "bun:test";
import { fromBase32 } from "../src/services/keys";
import { passwordLogin, verifyLoginTotp } from "../src/services/emailAuth";
import { hotp } from "../src/services/twoFactor";
import { call, newUser, testDeps, type TestDeps } from "./helpers";
import { passwordUser, totpFor } from "./passwords.test";

const key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
const salt = () => Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url");
const kdf = { kdf_memory: 65536, kdf_passes: 3, kdf_parallelism: 1 };
const signupBody = (email: string, kek = key()) => ({ email, salt: salt(), ...kdf, auth_key: key(), kek });

// totpCode makes a code for a raw base32 secret, moving the test clock there the way a person waiting
// for the next code would.
async function totpCode(deps: TestDeps, secret: string, aheadSteps = 2) {
  const step = Math.floor(Date.now() / 30_000) + aheadSteps;
  deps.now = () => new Date(step * 30_000 + 1000);
  return hotp(fromBase32(secret)!, step);
}

describe("email-first sign-in", () => {
  test("step 1 routes new addresses to sign-up and existing ones to sign-in", async () => {
    const deps = await testDeps();
    const user = await newUser(deps);
    const fresh = `fresh-${Date.now()}@example.com`;
    expect((await call(deps, "/auth/start", { method: "POST", body: { email: fresh } })).json).toEqual({ isNew: true, password: false });
    expect((await call(deps, "/auth/start", { method: "POST", body: { email: user.email.toUpperCase() } })).json).toEqual({ isNew: false, password: false });
    expect((await call(deps, "/auth/start", { method: "POST", body: { email: "nope" } })).status).toBe(400);
  });

  test("step 1 is rate limited", async () => {
    const deps = await testDeps();
    const email = `start-${Date.now()}@example.com`;
    for (let i = 0; i < 120; i++) {
      expect((await call(deps, "/auth/start", { method: "POST", body: { email } })).status).toBe(200);
    }
    const limited = await call(deps, "/auth/start", { method: "POST", body: { email } });
    expect(limited.status).toBe(429);
    expect(limited.json.code).toBe("rate_limited");
  });

  test("a new address goes password-create, email code, then mandatory TOTP before its first session", async () => {
    const deps = await testDeps();
    const email = `new-${Date.now()}@example.com`;
    const kek = key();
    const created = await call(deps, "/auth/sign-up", { method: "POST", body: signupBody(email, kek) });
    expect(created.status).toBe(200);
    expect(created.json.next).toBe("email_code");
    // Nothing is written for the address before its inbox is proved: no account, no password,
    // and no recovery key yet (that arrives with the key pair, at the code step).
    expect(created.json.recovery_key).toBeUndefined();
    expect(await deps.db.one(`SELECT 1 FROM users WHERE lower(email) = $1`, [email])).toBeUndefined();
    // No session yet: password-create alone signs nothing in.
    expect(created.json.access_token).toBeUndefined();

    // A wrong KEK is refused before the code is spent.
    const code = deps.mailer.codeFor(email);
    expect((await call(deps, "/auth/sign-up/verify", {
      method: "POST", body: { challenge: created.json.challenge, code, kek: key() },
    })).status).toBe(401);
    const verified = await call(deps, "/auth/sign-up/verify", {
      method: "POST", body: { challenge: created.json.challenge, code, kek },
    });
    expect(verified.status).toBe(200);
    expect(verified.json.next).toBe("totp");
    expect(verified.json.recovery_key).toMatch(/^([A-Z2-7]{4}-){12}[A-Z2-7]{4}$/);
    expect(verified.json.secret).toBeString();
    expect(verified.json.uri).toStartWith("otpauth://totp/");
    // Still no session: TOTP enrollment comes before the first one exists.
    expect(verified.json.access_token).toBeUndefined();

    // The emailed step is spent: the challenge waits for the authenticator now.
    expect((await call(deps, "/auth/sign-up/verify", {
      method: "POST", body: { challenge: created.json.challenge, code, kek },
    })).status).toBe(401);

    // A wrong authenticator code is refused; the right one starts the first session, holding the key.
    expect((await call(deps, "/auth/sign-up/totp", {
      method: "POST", body: { challenge: verified.json.challenge, code: "000000", kek },
    })).status).toBe(401);
    const done = await call(deps, "/auth/sign-up/totp", {
      method: "POST", body: { challenge: verified.json.challenge, code: await totpCode(deps, verified.json.secret), kek },
    });
    expect(done.status).toBe(200);
    expect(done.json.two_factor).toBe(true);
    const me = await call(deps, "/me", { token: done.json.access_token });
    expect(me.json).toMatchObject({ PasswordSet: true, TwoFactor: true, KeyInSession: true });
  });

  test("starting sign-up for someone else's address changes nothing for them", async () => {
    const deps = await testDeps();
    // A passwordless account (as OAuth or an emailed code leaves one), with its own session.
    const victim = await newUser(deps);
    const attackerKek = key();
    const started = await call(deps, "/auth/sign-up", {
      method: "POST", body: signupBody(victim.email, attackerKek),
    });
    expect(started.status).toBe(200);
    // No password was stored and no keys were made or replaced: the owner is not locked out.
    const row = await deps.db.one(`SELECT auth_key_hash FROM users WHERE id = $1`, [victim.userId]);
    expect(row!.auth_key_hash).toBeNull();
    expect(await deps.db.one(`SELECT 1 FROM user_keys WHERE user_id = $1`, [victim.userId])).toBeUndefined();
    // Even guessing at the emailed code leaves it that way.
    const wrong = deps.mailer.codeFor(victim.email) === "000000" ? "111111" : "000000";
    expect((await call(deps, "/auth/sign-up/verify", {
      method: "POST", body: { challenge: started.json.challenge, code: wrong, kek: attackerKek },
    })).status).toBe(401);
    expect((await deps.db.one(`SELECT auth_key_hash FROM users WHERE id = $1`, [victim.userId]))!.auth_key_hash).toBeNull();
    // And the owner still signs in with their own emailed code.
    expect((await call(deps, "/auth/verify-otp", {
      method: "POST", body: { email: victim.email, code: await requestCode(deps, victim.email) },
    })).status).toBe(200);
  });

  test("an existing address without two-step sign-in takes only the emailed code", async () => {
    const deps = await testDeps();
    const user = await newUser(deps);
    const done = await call(deps, "/auth/verify-otp", {
      method: "POST", body: { email: user.email, code: await requestCode(deps, user.email) },
    });
    expect(done.status).toBe(200);
    expect(done.json.access_token).toBeString();
    expect((await call(deps, "/me", { token: done.json.access_token })).json.KeyInSession).toBe(false);
  });

  test("an existing address with two-step sign-in takes the authenticator code next, and nothing else", async () => {
    const deps = await testDeps();
    const p = await passwordUser(deps);
    const { next } = await totpFor(deps, p.token);
    const half = await call(deps, "/auth/verify-otp", {
      method: "POST", body: { email: p.email, code: await requestCode(deps, p.email) },
    });
    expect(half.status).toBe(200);
    expect(half.json).toEqual({ challenge: expect.any(String), next: "totp" });
    // No session until the authenticator code checks out.
    expect(half.json.access_token).toBeUndefined();
    expect((await call(deps, "/auth/verify-totp", {
      method: "POST", body: { challenge: half.json.challenge, code: "000000" },
    })).status).toBe(401);
    const done = await call(deps, "/auth/verify-totp", {
      method: "POST", body: { challenge: half.json.challenge, code: await next() },
    });
    expect(done.status).toBe(200);
    expect(done.json.used_recovery_code).toBe(false);
    expect(done.json.two_factor).toBe(true);
  });

  test("the emailed code of an unknown address is refused without creating an account", async () => {
    const deps = await testDeps();
    const email = `ghost-${Date.now()}@example.com`;
    expect((await call(deps, "/auth/request-otp", { method: "POST", body: { email } })).status).toBe(202);
    const r = await call(deps, "/auth/verify-otp", {
      method: "POST", body: { email, code: deps.mailer.codeFor(email) },
    });
    expect(r.status).toBe(404);
    expect(r.json.code).toBe("account_not_found");
    expect(await deps.db.one(`SELECT 1 FROM users WHERE lower(email) = $1`, [email])).toBeUndefined();
  });

  test("an authenticator from before passwordless sign-in takes only the recovery key", async () => {
    const deps = await testDeps();
    const p = await passwordUser(deps);
    const { next } = await totpFor(deps, p.token);
    // As if enrolled before the server-sealed copy existed.
    await deps.db.exec(`UPDATE users SET totp_login_sealed = NULL WHERE id = $1`, [p.userId]);
    const half = await call(deps, "/auth/verify-otp", {
      method: "POST", body: { email: p.email, code: await requestCode(deps, p.email) },
    });
    expect(half.json.next).toBe("totp");
    expect((await call(deps, "/auth/verify-totp", {
      method: "POST", body: { challenge: half.json.challenge, code: await next() },
    })).status).toBe(401);
    const done = await call(deps, "/auth/verify-totp", {
      method: "POST", body: { challenge: half.json.challenge, code: p.recoveryKey },
    });
    expect(done.status).toBe(200);
    expect(done.json.used_recovery_code).toBe(true);
    expect((await call(deps, "/me", { token: done.json.access_token })).json.TwoFactor).toBe(false);
  });

  test("step 1 reveals a password account's salt and settings, and nothing for a passwordless one", async () => {
    const deps = await testDeps();
    const p = await passwordUser(deps);
    const plain = await newUser(deps);
    expect((await call(deps, "/auth/start", { method: "POST", body: { email: p.email.toUpperCase() } })).json)
      .toEqual({ isNew: false, password: true, salt: p.salt, kdf: { memory: 65536, passes: 3, parallelism: 1 } });
    const plainStatus = (await call(deps, "/auth/start", { method: "POST", body: { email: plain.email } })).json;
    expect(plainStatus).toEqual({ isNew: false, password: false });
    expect(plainStatus.salt).toBeUndefined();
    expect(plainStatus.kdf).toBeUndefined();
  });

  test("the password bridge backfills a legacy authenticator, then the authenticator signs in", async () => {
    const deps = await testDeps();
    const p = await passwordUser(deps);
    const { next } = await totpFor(deps, p.token);
    // As if enrolled before the server-sealed copy existed.
    await deps.db.exec(`UPDATE users SET totp_login_sealed = NULL WHERE id = $1`, [p.userId]);

    // A wrong KEK proves nothing and backfills nothing, with no hint which part was wrong.
    let error: unknown;
    try {
      await passwordLogin(deps, p.email, key());
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe("Email or password didn't work. Check both and try again.");
    expect((await deps.db.one(`SELECT totp_login_sealed FROM users WHERE id = $1`, [p.userId]))!.totp_login_sealed).toBeNull();

    const done = await passwordLogin(deps, p.email.toUpperCase(), p.kek);
    expect(done.userId).toBe(p.userId);
    expect(done.challenge).toBeString();
    expect(done.userKey).toBeInstanceOf(Uint8Array);
    expect((await deps.db.one(`SELECT totp_login_sealed FROM users WHERE id = $1`, [p.userId]))!.totp_login_sealed).not.toBeNull();

    const login = await verifyLoginTotp(deps, done.challenge!, await next());
    expect(login.userId).toBe(p.userId);
    expect(login.usedRecoveryCode).toBe(false);
  });

  test("password-login rejects wrong credentials generically and signs in a password user without two-step sign-in", async () => {
    const deps = await testDeps();
    const p = await passwordUser(deps);
    const plain = await newUser(deps);
    const generic = "Email or password didn't work. Check both and try again.";
    for (const body of [
      { email: p.email, kek: key() },
      { email: plain.email, kek: key() },
      { email: `ghost-${Date.now()}@example.com`, kek: key() },
    ]) {
      const r = await call(deps, "/auth/password-login", { method: "POST", body });
      expect(r.status).toBe(401);
      expect(r.json).toEqual({ code: "invalid_password", error: generic });
    }
    const malformed = await call(deps, "/auth/password-login", { method: "POST", body: { email: p.email, kek: "short" } });
    expect(malformed.status).toBe(400);
    expect(malformed.json.code).toBe("invalid_request");

    // No two-step sign-in: no challenge, and the route's session holds the account key.
    expect((await passwordLogin(deps, p.email, p.kek)).challenge).toBeNull();
    const done = await call(deps, "/auth/password-login", { method: "POST", body: { email: p.email, kek: p.kek } });
    expect(done.status).toBe(200);
    expect(done.json.next).toBeUndefined();
    expect(done.json.access_token).toBeString();
    expect(done.json.two_factor).toBe(false);
    expect((await call(deps, "/me", { token: done.json.access_token })).json).toMatchObject({ PasswordSet: true, KeyInSession: true });
  });

  test("the removed password step stays gone", async () => {
    const deps = await testDeps();
    const { email } = await newUser(deps);
    for (const path of ["/auth/prelogin", "/auth/sign-in", "/auth/sign-in/verify", "/auth/sign-in/totp"]) {
      expect((await call(deps, path, { method: "POST", body: { email } })).status).toBe(404);
    }
  });
});

async function requestCode(deps: TestDeps, email: string) {
  expect((await call(deps, "/auth/request-otp", { method: "POST", body: { email } })).status).toBe(202);
  return deps.mailer.codeFor(email);
}
