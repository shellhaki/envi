// Envi Cloud passwords: the device derives an auth key and a KEK with Argon2id; the server checks the auth
// key, emails a code, asks for the authenticator code when two-step sign-in is on, and unwraps the user's
// private key with the KEK for the new session.

import { equalHex, hashToken, hmacSha256Hex, randomToken, sha256Hex } from "../crypto";
import type { Queryable } from "../db";
import type { Deps } from "../deps";
import { setPasswordEmail } from "../emails/password";
import { Forbidden, Invalid, NotFound, RateLimited } from "../errors";
import { createUserKeys, hasUserKeys, newRecoveryKey, openUserKey, openWithRecoveryKey, rewrapUserKey } from "./keys";
import { checkLoginCode, sendLoginCode } from "./login";
import { endAllSessions } from "./sessions";
import { checkTotp, deviceTrusted, looksLikeRecoveryCode, totpEnabled, useRecoveryCode } from "./twoFactor";

// The weakest Argon2id settings a client may use, and the most it may be asked to spend.
export const KDF_DEFAULTS = { memory: 65536, passes: 3, parallelism: 1 };
const KDF_MAX = { memory: 1048576, passes: 10, parallelism: 4 };

const CHALLENGE_SECONDS = 10 * 60;
const TRIES_PER_15_MINUTES = 10;
const SETUP_LINK_DAYS = 7;

export type Kdf = { memory: number; passes: number; parallelism: number };
export type Prelogin = { salt: string; kdf: Kdf };

// NewPassword is what a device sends to set a password: the salt and settings it used, and the two keys.
export type NewPassword = { salt: string; kdf: Kdf; authKey: string; kek: string };

// prelogin returns the salt and settings a device needs to derive the auth key. An email without a password
// gets a made-up salt that stays the same, so the answer doesn't reveal who has an account.
export async function prelogin(deps: Deps, rawEmail: string): Promise<Prelogin> {
  const email = normalise(rawEmail);
  const row = await deps.db.one(
    `SELECT password_salt, kdf_memory, kdf_passes, kdf_parallelism FROM users
      WHERE lower(email) = $1 AND auth_key_hash IS NOT NULL`,
    [email],
  );
  if (row) {
    return {
      salt: Buffer.from(row.password_salt).toString("base64url"),
      kdf: { memory: row.kdf_memory, passes: row.kdf_passes, parallelism: row.kdf_parallelism },
    };
  }
  const fake = await hmacSha256Hex(deps.config.preloginSecret || deps.config.encryptionKey, `envi/fake-salt/v1|${email}`);
  return { salt: Buffer.from(fake.slice(0, 32), "hex").toString("base64url"), kdf: { ...KDF_DEFAULTS } };
}

// storePassword writes a password's salt, settings and auth key hash. isDefault: the re-encryption script's
// random password, which only a set-password link carries.
export async function storePassword(db: Queryable, userId: string, next: NewPassword, isDefault = false) {
  const saltBytes = decode(next.salt, 16, "salt");
  checkKdf(next.kdf);
  await db.exec(
    `UPDATE users SET password_salt = $2, auth_key_hash = $3, kdf_memory = $4, kdf_passes = $5,
            kdf_parallelism = $6, password_set_at = now(), password_is_default = $7
      WHERE id = $1`,
    [userId, saltBytes, Buffer.from(await authKeyHash(next.authKey), "hex"), next.kdf.memory, next.kdf.passes, next.kdf.parallelism, isDefault],
  );
}

// setPassword sets a first password (making the person's key pair) or changes one (re-wrapping it, which
// needs the current auth key and KEK). Returns the private key, and the recovery key when one was made.
export async function setPassword(
  deps: Deps, userId: string, next: NewPassword, current: { authKey: string; kek: string },
): Promise<{ userKey: Uint8Array; recoveryKey: string }> {
  const kek = decode(next.kek, 32, "kek");
  return deps.db.transaction(async (tx) => {
    const user = await tx.one(`SELECT auth_key_hash FROM users WHERE id = $1 FOR UPDATE`, [userId]);
    if (!user) throw new NotFound("account not found");
    let userKey: Uint8Array | null = null;
    let recoveryKey = "";
    if (user.auth_key_hash) {
      if (!current.authKey || !equalHex(Buffer.from(user.auth_key_hash).toString("hex"), await authKeyHash(current.authKey))) {
        throw new Forbidden("the current password is wrong");
      }
      userKey = await openUserKey(tx, userId, decode(current.kek, 32, "current_kek"));
    }
    if (userKey) {
      await rewrapUserKey(tx, userId, userKey, kek);
    } else {
      ({ privateKey: userKey, recoveryKey } = await createUserKeys(tx, userId, kek));
    }
    await storePassword(tx, userId, next);
    return { userKey, recoveryKey };
  });
}

// --- signing in -----------------------------------------------------------------

type Challenge = { userId: string; email: string; stage: "email" | "totp" };

async function readChallenge(deps: Deps, challenge: string): Promise<[string, Challenge]> {
  const key = `pw:challenge:${await sha256Hex(challenge)}`;
  const stored = await deps.redis.get(key);
  if (!stored) throw new Expired("this sign-in has expired; start again");
  return [key, JSON.parse(stored) as Challenge];
}

export class Expired extends Error {}

// startSignIn checks the auth key and, when it's right, emails a code. It returns a challenge that the
// next steps are checked against.
export async function startSignIn(deps: Deps, rawEmail: string, authKey: string): Promise<string> {
  const email = normalise(rawEmail);
  const tries = await deps.redis.incr(`pw:try:${email}`, 15 * 60);
  if (tries > TRIES_PER_15_MINUTES) throw new RateLimited("too many sign-in attempts; wait 15 minutes");

  const hash = await authKeyHash(authKey);
  const user = await deps.db.one(
    `SELECT id, auth_key_hash FROM users WHERE lower(email) = $1 AND auth_key_hash IS NOT NULL`,
    [email],
  );
  if (!user || !equalHex(Buffer.from(user.auth_key_hash).toString("hex"), hash)) throw new Forbidden("wrong email or password");

  await deps.redis.del(`pw:try:${email}`);
  await sendLoginCode(deps, email);
  const challenge = randomToken();
  const state: Challenge = { userId: user.id, email, stage: "email" };
  await deps.redis.set(`pw:challenge:${await sha256Hex(challenge)}`, JSON.stringify(state), CHALLENGE_SECONDS);
  return challenge;
}

export type StepResult = { userId: string; userKey: Uint8Array | null; next: "" | "totp" };

// verifyEmailCode is the second step. When two-step sign-in is on (and this device isn't remembered) it
// moves the challenge on to the authenticator code; otherwise sign-in is complete.
export async function verifyEmailCode(deps: Deps, challenge: string, code: string, kek: string, deviceToken: string): Promise<StepResult> {
  const [key, state] = await readChallenge(deps, challenge);
  if (state.stage !== "email") throw new Expired("this sign-in is waiting for the authenticator code");
  const userKey = await openUserKey(deps.db, state.userId, decode(kek, 32, "kek"));
  await checkLoginCode(deps, state.email, code);
  if ((await totpEnabled(deps.db, state.userId)) && !(await deviceTrusted(deps.db, state.userId, deviceToken))) {
    await deps.redis.set(key, JSON.stringify({ ...state, stage: "totp" }), CHALLENGE_SECONDS);
    return { userId: state.userId, userKey: null, next: "totp" };
  }
  await deps.redis.del(key);
  return { userId: state.userId, userKey, next: "" };
}

// verifyTotpCode is the third step: an authenticator code, or a recovery code (which turns two-step
// sign-in off so it can be set up again).
export async function verifyTotpCode(deps: Deps, challenge: string, code: string, kek: string): Promise<StepResult & { usedRecoveryCode: boolean }> {
  const [key, state] = await readChallenge(deps, challenge);
  if (state.stage !== "totp") throw new Expired("enter the emailed code first");
  const userKey = await openUserKey(deps.db, state.userId, decode(kek, 32, "kek"));
  if (!userKey) throw new Forbidden("this account has no key");
  const usedRecoveryCode = looksLikeRecoveryCode(code);
  if (usedRecoveryCode) await useRecoveryCode(deps, state.userId, code);
  else await checkTotp(deps, state.userId, userKey, code);
  await deps.redis.del(key);
  return { userId: state.userId, userKey, next: "", usedRecoveryCode };
}

// hasPassword says whether someone must sign in with a password (and so not with the email code alone).
export async function hasPassword(deps: Deps, rawEmail: string): Promise<boolean> {
  const row = await deps.db.one(`SELECT 1 FROM users WHERE lower(email) = $1 AND auth_key_hash IS NOT NULL`, [normalise(rawEmail)]);
  return Boolean(row);
}

// --- set-password links ---------------------------------------------------------------

// createSetupToken makes a single-use set-password link token. fresh: no default password travels with
// it, so using it makes a new key pair.
export async function createSetupToken(db: Queryable, userId: string, fresh: boolean): Promise<string> {
  const token = randomToken();
  await db.exec(
    `INSERT INTO password_setup_tokens (user_id, token_hash, fresh_keys, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(days => $4))`,
    [userId, await hashToken(token), fresh, SETUP_LINK_DAYS],
  );
  return token;
}

export const setupLink = (webUrl: string, token: string, defaultPassword = "") =>
  `${webUrl.replace(/\/+$/, "")}/set-password#${token}${defaultPassword ? "." + defaultPassword : ""}`;

async function setupRow(db: Queryable, token: string, lock = false) {
  const row = await db.one(
    `SELECT t.id, t.user_id, t.fresh_keys, u.email, u.password_salt, u.kdf_memory, u.kdf_passes, u.kdf_parallelism
       FROM password_setup_tokens t JOIN users u ON u.id = t.user_id
      WHERE t.token_hash = $1 AND t.used_at IS NULL AND t.expires_at > now()${lock ? " FOR UPDATE OF t" : ""}`,
    [await hashToken(token)],
  );
  if (!row) throw new Expired("this link was used or has expired; ask for a new one");
  return row;
}

// setupInfo tells the set-password page whose link it is and how to derive the default password's keys.
export async function setupInfo(deps: Deps, token: string) {
  const row = await setupRow(deps.db, token);
  return {
    email: row.email as string,
    fresh: Boolean(row.fresh_keys) || !row.password_salt,
    salt: row.password_salt ? Buffer.from(row.password_salt).toString("base64url") : "",
    kdf: { memory: row.kdf_memory ?? KDF_DEFAULTS.memory, passes: row.kdf_passes ?? KDF_DEFAULTS.passes, parallelism: row.kdf_parallelism ?? KDF_DEFAULTS.parallelism },
  };
}

// completeSetup sets the password from a link. With the default password's KEK the existing key pair is
// re-wrapped; a fresh link makes a new one. Every session ends. Returns the new recovery key.
export async function completeSetup(deps: Deps, token: string, currentKek: string, next: NewPassword): Promise<string> {
  const kek = decode(next.kek, 32, "kek");
  return deps.db.transaction(async (tx) => {
    const row = await setupRow(tx, token, true);
    const userId = row.user_id as string;
    let recoveryKey: string;
    const userKey = row.fresh_keys || !currentKek ? null : await openUserKey(tx, userId, decode(currentKek, 32, "current_kek"));
    if (userKey) {
      await rewrapUserKey(tx, userId, userKey, kek);
      recoveryKey = await newRecoveryKey(tx, userId, userKey);
    } else {
      if (!row.fresh_keys && (await hasUserKeys(tx, userId))) throw new Forbidden("this link needs the part after # that came in the email");
      ({ recoveryKey } = await createUserKeys(tx, userId, kek));
    }
    await storePassword(tx, userId, next);
    await tx.exec(`UPDATE password_setup_tokens SET used_at = now() WHERE user_id = $1 AND used_at IS NULL`, [userId]);
    await endAllSessions(tx, userId);
    return recoveryKey;
  });
}

// sendNewLink emails a fresh set-password link to someone who still has the default password (their first
// link was lost). It says nothing about whether the email has an account.
export async function sendNewLink(deps: Deps, rawEmail: string): Promise<void> {
  const email = normalise(rawEmail);
  if ((await deps.redis.incr(`pw:newlink:${email}`, 60 * 60)) > 3) throw new RateLimited("too many links asked for; wait an hour");
  const user = await deps.db.one(`SELECT id, email FROM users WHERE lower(email) = $1 AND password_is_default`, [email]);
  if (!user) return;
  const token = await createSetupToken(deps.db, user.id, true);
  await deps.mailer.send(setPasswordEmail(user.email, setupLink(deps.config.webUrl, token), false));
}

// --- forgotten passwords -------------------------------------------------------------------

// startRecovery emails a code to someone with a password of their own. Silent otherwise.
export async function startRecovery(deps: Deps, rawEmail: string): Promise<void> {
  const email = normalise(rawEmail);
  const user = await deps.db.one(`SELECT 1 FROM users WHERE lower(email) = $1 AND auth_key_hash IS NOT NULL`, [email]);
  if (user) await sendLoginCode(deps, email);
}

export type Recovery = { email: string; code: string; recoveryKey: string; twoFactorCode: string; next: NewPassword };

// recoverAccount sets a new password after a forgotten one: the emailed code, plus the authenticator (or a
// recovery code) when two-step sign-in is on. With the recovery key, the key pair and all access survive;
// without it, a new key pair is made and teammates re-share access. Every session ends.
export async function recoverAccount(deps: Deps, input: Recovery): Promise<string> {
  const email = normalise(input.email);
  const user = await deps.db.one(`SELECT id FROM users WHERE lower(email) = $1 AND auth_key_hash IS NOT NULL`, [email]);
  if (!user) throw new Forbidden("invalid or expired code");
  const userId = user.id as string;
  const kek = decode(input.next.kek, 32, "kek");
  const userKey = input.recoveryKey ? await openWithRecoveryKey(deps.db, userId, input.recoveryKey) : null;
  await checkLoginCode(deps, email, input.code);
  if (await totpEnabled(deps.db, userId)) {
    if (!input.twoFactorCode) throw new Forbidden("enter a code from your authenticator, or a recovery code");
    if (looksLikeRecoveryCode(input.twoFactorCode)) await useRecoveryCode(deps, userId, input.twoFactorCode);
    else if (userKey) await checkTotp(deps, userId, userKey, input.twoFactorCode);
    else throw new Forbidden("without your recovery key, use one of your two-step recovery codes");
  }
  return deps.db.transaction(async (tx) => {
    let recoveryKey: string;
    if (userKey) {
      await rewrapUserKey(tx, userId, userKey, kek);
      recoveryKey = await newRecoveryKey(tx, userId, userKey);
    } else {
      ({ recoveryKey } = await createUserKeys(tx, userId, kek));
    }
    await storePassword(tx, userId, input.next);
    await endAllSessions(tx, userId);
    return recoveryKey;
  });
}

// --- checks ------------------------------------------------------------------------------

function checkKdf(kdf: Kdf) {
  const ok = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max;
  if (!ok(kdf.memory, KDF_DEFAULTS.memory, KDF_MAX.memory) || !ok(kdf.passes, KDF_DEFAULTS.passes, KDF_MAX.passes)
    || !ok(kdf.parallelism, KDF_DEFAULTS.parallelism, KDF_MAX.parallelism)) {
    throw new Invalid(`Argon2id settings must be at least memory ${KDF_DEFAULTS.memory} KiB, ${KDF_DEFAULTS.passes} passes, parallelism ${KDF_DEFAULTS.parallelism}`);
  }
}

export async function authKeyHash(authKey: string): Promise<string> {
  const bytes = decode(authKey, 32, "auth_key");
  return Buffer.from(await crypto.subtle.digest("SHA-256", new Uint8Array(bytes))).toString("hex");
}

export function decode(value: string, length: number, name: string): Uint8Array {
  const bytes = /^[A-Za-z0-9_-]+$/.test(value ?? "") ? Buffer.from(value, "base64url") : Buffer.alloc(0);
  if (bytes.length !== length) throw new Invalid(`${name} must be ${length} bytes, base64url`);
  return new Uint8Array(bytes);
}

function normalise(email: string) {
  return email.trim().toLowerCase();
}
