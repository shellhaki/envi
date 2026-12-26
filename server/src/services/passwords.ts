// Envi Cloud passwords: the device derives an auth key and a KEK with Argon2id; the server keeps only the
// auth key's hash, and unwraps the user's private key with the KEK when a password is set, changed or
// recovered. Passwords are never entered to sign in.

import { argon2idAsync } from "@noble/hashes/argon2.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { equalHex, hashToken, randomToken } from "../crypto";
import type { Queryable } from "../db";
import type { Deps } from "../deps";
import { setPasswordEmail } from "../emails/password";
import { deriveKey, publicKeyOf, randomBytes, unwrap, wrap } from "../envelope";
import { Forbidden, Invalid, NotFound, RateLimited } from "../errors";
import { createUserKeys, newRecoveryKey, openUserKey, openWithRecoveryKey, rewrapUserKey, userPublicKey } from "./keys";
import { checkLoginCode, sendLoginCode } from "./login";
import { endAllSessions } from "./sessions";
import { looksLikeRecoveryCode, totpEnabled, useRecoveryCode, useRecoveryKey } from "./twoFactor";

// The weakest Argon2id settings a client may use, and the most it may be asked to spend.
export const KDF_DEFAULTS = { memory: 65536, passes: 3, parallelism: 1 };
const KDF_MAX = { memory: 1048576, passes: 10, parallelism: 4 };

const SETUP_LINK_DAYS = 7;

export type Kdf = { memory: number; passes: number; parallelism: number };

// NewPassword is what a device sends to set a password: the salt and settings it used, and the two keys.
export type NewPassword = { salt: string; kdf: Kdf; authKey: string; kek: string };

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
    // Every other session ends with the password change: its wrapped user key still opens the
    // (re-wrapped) private key, so a stolen token would otherwise survive. The route mints the
    // fresh current session after this transaction commits.
    await endAllSessions(tx, userId);
    await tx.exec(`UPDATE password_setup_tokens SET used_at = now(), password_sealed = NULL WHERE user_id = $1 AND used_at IS NULL`, [userId]);
    return { userKey, recoveryKey };
  });
}

// A sign-in step past its challenge answers with this: start the flow again.
export class Expired extends Error {}

// hasPassword says whether an address has a password of its own. GitHub sign-in defers to it.
export async function hasPassword(deps: Deps, rawEmail: string): Promise<boolean> {
  const row = await deps.db.one(`SELECT 1 FROM users WHERE lower(email) = $1 AND auth_key_hash IS NOT NULL`, [normalise(rawEmail)]);
  return Boolean(row);
}

// passwordLoginParams returns the salt and Argon2id settings a password sign-in for an address needs
// to derive its keys on the device, or null when the address has no password of its own. The salt is
// not secret; revealing it (with password presence) is the same accepted enumeration as whether an
// address is new, and the sign-in page cannot route legacy password accounts without it.
export async function passwordLoginParams(deps: Deps, rawEmail: string): Promise<{ salt: string; kdf: Kdf } | null> {
  const row = await deps.db.one(
    `SELECT password_salt, kdf_memory, kdf_passes, kdf_parallelism FROM users WHERE lower(email) = $1 AND auth_key_hash IS NOT NULL`,
    [normalise(rawEmail)],
  );
  if (!row?.password_salt) return null;
  return {
    salt: b64(new Uint8Array(row.password_salt)),
    kdf: { memory: Number(row.kdf_memory), passes: Number(row.kdf_passes), parallelism: Number(row.kdf_parallelism) },
  };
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
  // Validate the new password material before spending the emailed code, so a rejected password
  // cannot burn it (storePassword checks the same things again inside the transaction).
  decode(input.next.salt, 16, "salt");
  checkKdf(input.next.kdf);
  await authKeyHash(input.next.authKey);
  await checkLoginCode(deps, email, input.code);
  return deps.db.transaction(async (tx) => {
    // With two-step sign-in on, the recovery key stands in for the authenticator: it proves more than a code.
    // Spending the recovery code and turning two-step sign-in off happen in this transaction, so a
    // later failure here rolls both back instead of leaving 2FA off with the old password.
    if (!userKey && (await totpEnabled(tx, userId))) {
      if (input.twoFactorCode && looksLikeRecoveryCode(input.twoFactorCode)) await useRecoveryCode(deps, userId, input.twoFactorCode, tx);
      else throw new Forbidden("two-step sign-in is on, so resetting your password needs your recovery key");
    }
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
  const inRange = (value: number, min: number, max: number) => Number.isInteger(value) && value >= min && value <= max;
  if (!inRange(kdf.memory, KDF_DEFAULTS.memory, KDF_MAX.memory) || !inRange(kdf.passes, KDF_DEFAULTS.passes, KDF_MAX.passes)
    || !inRange(kdf.parallelism, KDF_DEFAULTS.parallelism, KDF_MAX.parallelism)) {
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
