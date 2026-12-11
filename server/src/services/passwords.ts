// Envi Cloud passwords: the device derives an auth key and a KEK with Argon2id; the server checks the auth
// key, emails a code, asks for the authenticator code when two-step sign-in is on, and unwraps the user's
// private key with the KEK for the new session.

import { argon2idAsync } from "@noble/hashes/argon2.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { equalHex, hashToken, hmacSha256Hex, randomToken, sha256Hex } from "../crypto";
import type { Queryable } from "../db";
import type { Deps } from "../deps";
import { setPasswordEmail } from "../emails/password";
import { deriveKey, publicKeyOf, randomBytes, unwrap, wrap } from "../envelope";
import { Forbidden, Invalid, NotFound, RateLimited } from "../errors";
import { createUserKeys, newRecoveryKey, openUserKey, openWithRecoveryKey, rewrapUserKey, userPublicKey } from "./keys";
import { checkLoginCode, sendLoginCode } from "./login";
import { endAllSessions } from "./sessions";
import { checkTotp, deviceTrusted, looksLikeRecoveryCode, looksLikeRecoveryKey, totpEnabled, useRecoveryCode, useRecoveryKey } from "./twoFactor";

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

const text = new TextEncoder();
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");

// derivePasswordKeys is the same derivation as the CLI's password.go and the web's lib/password.ts. The
// server runs it only for default passwords it makes itself; people's own passwords are derived on their device.
export async function derivePasswordKeys(password: string, salt: Uint8Array, kdf: Kdf) {
  const master = await argon2idAsync(text.encode(password.normalize("NFC")), salt, { m: kdf.memory, t: kdf.passes, p: kdf.parallelism, dkLen: 32 });
  return {
    authKey: hkdf(sha256, master, undefined, text.encode("envi/auth/v1"), 32),
    kek: hkdf(sha256, master, undefined, text.encode("envi/kek/v1"), 32),
  };
}

// newDefaultPassword makes a random 32-character password and its keys, ready for storePassword.
export async function newDefaultPassword(): Promise<{ password: string; next: NewPassword }> {
  const password = b64(randomBytes(24));
  const salt = randomBytes(16);
  const keys = await derivePasswordKeys(password, salt, KDF_DEFAULTS);
  return { password, next: { salt: b64(salt), kdf: { ...KDF_DEFAULTS }, authKey: b64(keys.authKey), kek: b64(keys.kek) } };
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
// needs the current auth key and KEK). Someone still on a default password changes it with the key their
// session holds instead: they just signed in with it. Returns the private key, and the recovery key when
// one was made (a first password, or leaving the default one).
export async function setPassword(
  deps: Deps, userId: string, next: NewPassword, current: { authKey: string; kek: string }, sessionKey: Uint8Array | null = null,
): Promise<{ userKey: Uint8Array; recoveryKey: string }> {
  const kek = decode(next.kek, 32, "kek");
  return deps.db.transaction(async (tx) => {
    const user = await tx.one(`SELECT auth_key_hash, password_is_default FROM users WHERE id = $1 FOR UPDATE`, [userId]);
    if (!user) throw new NotFound("account not found");
    let userKey: Uint8Array | null = null;
    let recoveryKey = "";
    if (user.auth_key_hash && user.password_is_default && sessionKey) {
      const publicKey = await userPublicKey(tx, userId);
      if (!publicKey || !equalHex(b64(publicKey), b64(publicKeyOf(sessionKey)))) throw new Forbidden("sign in again");
      userKey = sessionKey;
    } else if (user.auth_key_hash) {
      if (!current.authKey || !equalHex(Buffer.from(user.auth_key_hash).toString("hex"), await authKeyHash(current.authKey))) {
        throw new Forbidden("the current password is wrong");
      }
      userKey = await openUserKey(tx, userId, decode(current.kek, 32, "current_kek"));
    }
    if (userKey) {
      await rewrapUserKey(tx, userId, userKey, kek);
      if (user.password_is_default) recoveryKey = await newRecoveryKey(tx, userId, userKey);
    } else {
      ({ privateKey: userKey, recoveryKey } = await createUserKeys(tx, userId, kek));
    }
    await storePassword(tx, userId, next);
    await tx.exec(`UPDATE password_setup_tokens SET used_at = now(), password_sealed = NULL WHERE user_id = $1 AND used_at IS NULL`, [userId]);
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

// verifyTotpCode is the third step: an authenticator code, or the recovery key for a lost phone (which
// turns two-step sign-in off so it can be set up again).
export async function verifyTotpCode(deps: Deps, challenge: string, code: string, kek: string): Promise<StepResult & { usedRecoveryCode: boolean }> {
  const [key, state] = await readChallenge(deps, challenge);
  if (state.stage !== "totp") throw new Expired("enter the emailed code first");
  const userKey = await openUserKey(deps.db, state.userId, decode(kek, 32, "kek"));
  if (!userKey) throw new Forbidden("this account has no key");
  let usedRecoveryCode = true;
  if (looksLikeRecoveryKey(code)) await useRecoveryKey(deps, state.userId, code);
  else if (looksLikeRecoveryCode(code)) await useRecoveryCode(deps, state.userId, code);
  else {
    await checkTotp(deps, state.userId, userKey, code);
    usedRecoveryCode = false;
  }
  await deps.redis.del(key);
  return { userId: state.userId, userKey, next: "", usedRecoveryCode };
}

// hasPassword says whether someone must sign in with a password (and so not with the email code alone).
export async function hasPassword(deps: Deps, rawEmail: string): Promise<boolean> {
  const row = await deps.db.one(`SELECT 1 FROM users WHERE lower(email) = $1 AND auth_key_hash IS NOT NULL`, [normalise(rawEmail)]);
  return Boolean(row);
}

// --- set-password links ---------------------------------------------------------------
// A link shows its default password once. The re-encryption script stores that password wrapped by a key
// derived from the link's token, which only the email holds. A link someone asks for later carries no
// password: opening it makes a new default password and a new key pair.

const LINK_PURPOSE = "envi/setup-link/v1";
const linkBound = (userId: string) => `setup-link|${userId}`;

// createSetupToken makes a single-use link token, carrying the default password when one is given.
export async function createSetupToken(db: Queryable, userId: string, defaultPassword = ""): Promise<string> {
  const token = randomToken();
  const sealed = defaultPassword ? Buffer.from(await wrap(deriveKey(token, LINK_PURPOSE), text.encode(defaultPassword), linkBound(userId))) : null;
  await db.exec(
    `INSERT INTO password_setup_tokens (user_id, token_hash, fresh_keys, password_sealed, expires_at)
     VALUES ($1, $2, $3, $4, now() + make_interval(days => $5))`,
    [userId, await hashToken(token), !defaultPassword, sealed, SETUP_LINK_DAYS],
  );
  return token;
}

export const setupLink = (webUrl: string, token: string) => `${webUrl.replace(/\/+$/, "")}/set-password#${token}`;

const ALREADY_SET = "you have already chosen your own password; sign in with it, or reset it if you forgot it";

// revealSetup opens a link: it returns the email and the default password, once, and spends the link (and
// every other open link for that person). A link without a password makes one, with a new key pair, and
// ends every session.
export async function revealSetup(deps: Deps, token: string): Promise<{ email: string; password: string }> {
  const hash = await hashToken(token);
  const gone = () => new Expired("this link was used or has expired; ask for a new one on the sign-in page");
  const peek = await deps.db.one(
    `SELECT password_sealed IS NULL AS fresh FROM password_setup_tokens WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()`,
    [hash],
  );
  if (!peek) throw gone();
  // Argon2id takes a few seconds, so a new default password is made before the transaction, not inside it.
  const fresh = peek.fresh ? await newDefaultPassword() : null;
  return deps.db.transaction(async (tx) => {
    const row = await tx.one(
      `SELECT t.user_id, t.password_sealed, u.email, u.auth_key_hash IS NOT NULL AND NOT u.password_is_default AS own
         FROM password_setup_tokens t JOIN users u ON u.id = t.user_id
        WHERE t.token_hash = $1 AND t.used_at IS NULL AND t.expires_at > now() FOR UPDATE OF t, u`,
      [hash],
    );
    if (!row) throw gone();
    const userId = row.user_id as string;
    if (row.own) throw new Expired(ALREADY_SET);
    let password: string;
    if (row.password_sealed) {
      password = new TextDecoder().decode(await unwrap(deriveKey(token, LINK_PURPOSE), new Uint8Array(row.password_sealed), linkBound(userId)));
    } else {
      if (!fresh) throw gone();
      password = fresh.password;
      await createUserKeys(tx, userId, decode(fresh.next.kek, 32, "kek"));
      await storePassword(tx, userId, fresh.next, true);
      await endAllSessions(tx, userId);
    }
    await tx.exec(`UPDATE password_setup_tokens SET used_at = now(), password_sealed = NULL WHERE user_id = $1 AND used_at IS NULL`, [userId]);
    return { email: row.email as string, password };
  });
}

// sendNewLink emails a link to someone without a password of their own: still on the default one (their
// first link was lost or used), or with none yet. Nothing changes until the link is opened. It says nothing
// about whether the email has an account.
export async function sendNewLink(deps: Deps, rawEmail: string): Promise<void> {
  const email = normalise(rawEmail);
  if ((await deps.redis.incr(`pw:newlink:${email}`, 60 * 60)) > 3) throw new RateLimited("too many links asked for; wait an hour");
  const user = await deps.db.one(
    `SELECT id, email FROM users WHERE lower(email) = $1 AND (auth_key_hash IS NULL OR password_is_default)`,
    [email],
  );
  if (!user) return;
  const token = await createSetupToken(deps.db, user.id);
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

// recoverAccount sets a new password after a forgotten one: the emailed code, plus the recovery key when
// two-step sign-in is on. With the recovery key, the key pair and all access survive;
// without it, a new key pair is made and teammates re-share access. Every session ends.
export async function recoverAccount(deps: Deps, input: Recovery): Promise<string> {
  const email = normalise(input.email);
  const user = await deps.db.one(`SELECT id FROM users WHERE lower(email) = $1 AND auth_key_hash IS NOT NULL`, [email]);
  if (!user) throw new Forbidden("invalid or expired code");
  const userId = user.id as string;
  const kek = decode(input.next.kek, 32, "kek");
  const userKey = input.recoveryKey ? await openWithRecoveryKey(deps.db, userId, input.recoveryKey) : null;
  await checkLoginCode(deps, email, input.code);
  // With two-step sign-in on, the recovery key stands in for the authenticator: it proves more than a code.
  if (!userKey && (await totpEnabled(deps.db, userId))) {
    if (input.twoFactorCode && looksLikeRecoveryCode(input.twoFactorCode)) await useRecoveryCode(deps, userId, input.twoFactorCode);
    else throw new Forbidden("two-step sign-in is on, so resetting your password needs your recovery key");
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
