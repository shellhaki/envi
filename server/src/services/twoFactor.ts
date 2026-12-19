// Two-step sign-in: TOTP authenticator codes, the recovery key as the way past a lost phone, and remembered devices.
//
// The TOTP secret is sealed to the person's public key, so checking a code needs their private key:
// at sign-in it comes from the password (the KEK); in Settings, from the session.

import { equalHex, hashToken, randomToken, sha256Hex } from "../crypto";
import type { Db, Queryable } from "../db";
import type { Deps } from "../deps";
import { open, randomBytes, seal } from "../envelope";
import { Forbidden, Invalid, KeyMissing, RateLimited } from "../errors";
import { base32, fromBase32, openWithRecoveryKey, userPublicKey } from "./keys";
import { claimOnce } from "./login";

const STEP_SECONDS = 30;
export const TRUSTED_DEVICE_DAYS = 30;
const GUESSES_PER_15_MINUTES = 10;

const totpBound = (userId: string) => `totp|${userId}`;

// hotp is RFC 4226: HMAC-SHA1 over the counter, cut down to six digits.
export async function hotp(secret: Uint8Array, counter: number): Promise<string> {
  const message = new Uint8Array(8);
  new DataView(message.buffer).setBigUint64(0, BigInt(counter));
  const key = await crypto.subtle.importKey("raw", secret as BufferSource, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, message));
  const at = mac[19] & 0x0f;
  const value = ((mac[at] & 0x7f) << 24) | (mac[at + 1] << 16) | (mac[at + 2] << 8) | mac[at + 3];
  return String(value % 1_000_000).padStart(6, "0");
}

// matchingStep returns the 30-second step a code belongs to (this one, or one either side for clock
// drift), or -1.
export async function matchingStep(secret: Uint8Array, code: string, now: Date): Promise<number> {
  const typed = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(typed)) return -1;
  const step = Math.floor(now.getTime() / 1000 / STEP_SECONDS);
  for (const s of [step, step - 1, step + 1]) {
    if (equalHex(await sha256Hex(await hotp(secret, s)), await sha256Hex(typed))) return s;
  }
  return -1;
}

export function otpauthUri(email: string, secret: Uint8Array): string {
  const label = encodeURIComponent(`Envi:${email}`);
  return `otpauth://totp/${label}?secret=${base32(secret)}&issuer=Envi&algorithm=SHA1&digits=6&period=${STEP_SECONDS}`;
}

export async function totpEnabled(db: Queryable, userId: string): Promise<boolean> {
  const row = await db.one(`SELECT totp_enabled_at IS NOT NULL AS on FROM users WHERE id = $1`, [userId]);
  return Boolean(row?.on);
}

// startTotp makes a new secret, keeps it sealed as pending, and returns it for the authenticator app.
export async function startTotp(deps: Deps, userId: string) {
  const publicKey = await userPublicKey(deps.db, userId);
  if (!publicKey) throw new KeyMissing("set a password before turning on two-step sign-in");
  const user = await deps.db.one(`SELECT email FROM users WHERE id = $1`, [userId]);
  const secret = randomBytes(20);
  await deps.db.exec(`UPDATE users SET totp_pending_sealed = $2 WHERE id = $1`, [
    userId, Buffer.from(await seal(publicKey, secret, totpBound(userId))),
  ]);
  return { secret: base32(secret), uri: otpauthUri(user!.email, secret) };
}

// confirmTotp turns two-step sign-in on once a code from the new secret checks out. There are no separate
// recovery codes: the recovery key, which also resets a forgotten password, gets past a lost phone.
export async function confirmTotp(deps: Deps, userId: string, userKey: Uint8Array | null, code: string): Promise<void> {
  if (!userKey) throw new KeyMissing("sign in with your password to set up two-step sign-in");
  await confirmPendingSecret(deps, userId, userKey, code);
}

// confirmPendingSecret checks a code against the pending secret and turns two-step sign-in on,
// keeping a server-sealed copy for passwordless sign-in. Shared by Settings and sign-up.
export async function confirmPendingSecret(deps: Deps, userId: string, userKey: Uint8Array, code: string): Promise<Uint8Array> {
  const row = await deps.db.one(`SELECT totp_pending_sealed FROM users WHERE id = $1`, [userId]);
  if (!row?.totp_pending_sealed) throw new Invalid("start two-step setup first");
  const secret = await open(userKey, row.totp_pending_sealed, totpBound(userId));
  await guessAllowed(deps, userId);
  const step = await matchingStep(secret, code, deps.now());
  if (step < 0) throw new Forbidden("that code doesn't match; check the time on your phone and try the next one");
  await deps.redis.set(`totp:last:${userId}`, String(step), 3 * STEP_SECONDS);
  // Atomic promotion: only the caller that claims the pending secret may go on to clear recovery
  // codes and seal the login copy; a concurrent confirm finds nothing pending and fails here.
  const promoted = await deps.db.exec(
    `UPDATE users SET totp_sealed = totp_pending_sealed, totp_pending_sealed = NULL, totp_enabled_at = now() WHERE id = $1 AND totp_pending_sealed IS NOT NULL`, [userId],
  );
  if (promoted !== 1) throw new Invalid("start two-step setup first");
  await deps.db.exec(`DELETE FROM recovery_codes WHERE user_id = $1`, [userId]);
  // A passwordless sign-in checks codes without the account key, so it uses a copy sealed to the
  // server key. Without a server key (after cutover) this is skipped: sign-in then takes only the
  // recovery key until two-step sign-in is set up again.
  try {
    await sealLoginSecret(deps, userId, secret);
  } catch (err) {
    console.warn(`totp server copy for user ${userId} not stored: ${(err as Error).message}`);
  }
  return secret;
}

// sealLoginSecret keeps the confirmed secret sealed to the server key, for passwordless sign-in.
export async function sealLoginSecret(deps: Deps, userId: string, secret: Uint8Array): Promise<void> {
  await deps.db.exec(`UPDATE users SET totp_login_sealed = $2 WHERE id = $1`, [
    userId, await deps.cipher.seal(Buffer.from(secret).toString("base64url")),
  ]);
}

// backfillLoginSecret seals a server copy of an authenticator enrolled before passwordless sign-in
// existed, opening the userKey-sealed secret the person proved they hold (via their password KEK).
// Returns true when a copy was sealed now; false when two-step sign-in is off, never enrolled, or a
// copy already exists. Best-effort: callers log and carry on, as confirmPendingSecret does.
export async function backfillLoginSecret(deps: Deps, userId: string, userKey: Uint8Array): Promise<boolean> {
  const row = await deps.db.one(
    `SELECT totp_enabled_at, totp_sealed, totp_login_sealed FROM users WHERE id = $1`, [userId],
  );
  if (!row?.totp_enabled_at || !row.totp_sealed || row.totp_login_sealed) return false;
  const secret = await open(userKey, row.totp_sealed, totpBound(userId));
  await sealLoginSecret(deps, userId, secret);
  return true;
}

// openLoginSecret reads the server-sealed copy. null: never enrolled, or enrolled before passwordless
// sign-in existed. Throws when the copy won't open (no server key).
export async function openLoginSecret(deps: Deps, userId: string): Promise<Uint8Array | null> {
  const row = await deps.db.one(`SELECT totp_login_sealed FROM users WHERE id = $1`, [userId]);
  if (!row?.totp_login_sealed) return null;
  return new Uint8Array(Buffer.from(await deps.cipher.open(new Uint8Array(row.totp_login_sealed)), "base64url"));
}

// checkLoginTotp checks the authenticator step of a passwordless sign-in: a current code, or the
// recovery key (or an old recovery code) for a lost phone, which turns two-step sign-in off. Without
// a server-sealed copy (enrolled before passwordless sign-in) only the recovery ways pass.
export async function checkLoginTotp(deps: Deps, userId: string, code: string): Promise<{ userKey: Uint8Array | null; usedRecoveryCode: boolean }> {
  if (looksLikeRecoveryKey(code)) return { userKey: await useRecoveryKey(deps, userId, code), usedRecoveryCode: true };
  if (looksLikeRecoveryCode(code)) {
    await useRecoveryCode(deps, userId, code);
    return { userKey: null, usedRecoveryCode: true };
  }
  const secret = await openLoginSecret(deps, userId);
  if (!secret) throw new Forbidden("this account's authenticator predates passwordless sign-in; enter the recovery key instead");
  await guessAllowed(deps, userId);
  const step = await matchingStep(secret, code, deps.now());
  const last = Number((await deps.redis.get(`totp:last:${userId}`)) ?? -1);
  if (step < 0 || step <= last) throw new Forbidden("that code doesn't match");
  if (!(await claimOnce(deps.redis, `totp:take:${userId}:${step}`, 3 * STEP_SECONDS))) throw new Forbidden("that code doesn't match");
  await deps.redis.set(`totp:last:${userId}`, String(step), 3 * STEP_SECONDS);
  await deps.redis.del(`totp:try:${userId}`);
  return { userKey: null, usedRecoveryCode: false };
}

// disableTotp turns two-step sign-in off, after a current code.
export async function disableTotp(deps: Deps, userId: string, userKey: Uint8Array | null, code: string): Promise<void> {
  if (!userKey) throw new KeyMissing("sign in with your password to change two-step sign-in");
  await checkTotp(deps, userId, userKey, code);
  await turnOff(deps.db, userId);
}

async function turnOff(db: Queryable, userId: string) {
  await db.exec(`UPDATE users SET totp_sealed = NULL, totp_pending_sealed = NULL, totp_enabled_at = NULL, totp_login_sealed = NULL WHERE id = $1`, [userId]);
  await db.exec(`DELETE FROM recovery_codes WHERE user_id = $1`, [userId]);
  await db.exec(`DELETE FROM trusted_devices WHERE user_id = $1`, [userId]);
}

async function guessAllowed(deps: Deps, userId: string) {
  if ((await deps.redis.incr(`totp:try:${userId}`, 15 * 60)) > GUESSES_PER_15_MINUTES) {
    throw new RateLimited("too many wrong codes; wait 15 minutes");
  }
}

// checkTotp throws Forbidden unless the code is right and hasn't been used before.
export async function checkTotp(deps: Deps, userId: string, userKey: Uint8Array, code: string): Promise<void> {
  const row = await deps.db.one(`SELECT totp_sealed FROM users WHERE id = $1`, [userId]);
  if (!row?.totp_sealed) throw new Invalid("two-step sign-in is off");
  await guessAllowed(deps, userId);
  const secret = await open(userKey, row.totp_sealed, totpBound(userId));
  const step = await matchingStep(secret, code, deps.now());
  const last = Number((await deps.redis.get(`totp:last:${userId}`)) ?? -1);
  if (step < 0 || step <= last) throw new Forbidden("that code doesn't match");
  if (!(await claimOnce(deps.redis, `totp:take:${userId}:${step}`, 3 * STEP_SECONDS))) throw new Forbidden("that code doesn't match");
  await deps.redis.set(`totp:last:${userId}`, String(step), 3 * STEP_SECONDS);
  await deps.redis.del(`totp:try:${userId}`);
}

const recoveryHash = (code: string) => hashToken(code.toLowerCase().replace(/[^a-z2-7]/g, ""));

export function looksLikeRecoveryCode(code: string): boolean {
  const clean = code.toLowerCase().replace(/[^a-z2-7]/g, "");
  return clean.length === 10 && /[a-z]/.test(clean) && fromBase32(clean) !== null;
}

// looksLikeRecoveryKey: 32 bytes in base32 (52 characters, typed in groups of four).
export function looksLikeRecoveryKey(code: string): boolean {
  return code.toUpperCase().replace(/[^A-Z2-7]/g, "").length >= 50;
}

// useRecoveryKey gets past a lost phone: the recovery key opens the person's private key, which proves it,
// and two-step sign-in turns off so it can be set up again. Returns the private key.
export async function useRecoveryKey(deps: Deps, userId: string, recoveryKey: string): Promise<Uint8Array> {
  await guessAllowed(deps, userId);
  const userKey = await openWithRecoveryKey(deps.db, userId, recoveryKey);
  await turnOff(deps.db, userId);
  return userKey;
}

// useRecoveryCode spends one of the recovery codes made before the recovery key took their place, which turns two-step sign-in off so it can be set up again.
export async function useRecoveryCode(deps: Deps, userId: string, code: string, db: Queryable = deps.db): Promise<void> {
  await guessAllowed(deps, userId);
  const used = await db.exec(
    `UPDATE recovery_codes SET used_at = now() WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL`,
    [userId, await recoveryHash(code)],
  );
  if (used === 0) throw new Forbidden("that recovery code doesn't match or was used");
  await turnOff(db, userId);
}

// trustDevice remembers a device for 30 days and returns its token (kept by the device, hashed here).
export async function trustDevice(db: Queryable, userId: string): Promise<string> {
  const token = randomToken();
  await db.exec(
    `INSERT INTO trusted_devices (user_id, token_hash, expires_at) VALUES ($1, $2, now() + make_interval(days => $3))`,
    [userId, await hashToken(token), TRUSTED_DEVICE_DAYS],
  );
  return token;
}

export async function deviceTrusted(db: Db, userId: string, token: string): Promise<boolean> {
  if (!token) return false;
  const row = await db.one(
    `SELECT 1 FROM trusted_devices d JOIN users u ON u.id = d.user_id
      WHERE d.user_id = $1 AND d.token_hash = $2 AND d.expires_at > now() AND u.remember_devices`,
    [userId, await hashToken(token)],
  );
  return Boolean(row);
}

export async function setRememberDevices(db: Db, userId: string, on: boolean): Promise<void> {
  await db.exec(`UPDATE users SET remember_devices = $2 WHERE id = $1`, [userId, on]);
  if (!on) await db.exec(`DELETE FROM trusted_devices WHERE user_id = $1`, [userId]);
}
