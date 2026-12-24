// Device login: the CLI gets a secret device code and a short user code, the user approves
// the user code on the website, and the CLI polls with its device code until it's approved.

import { hashToken, randomBelow, randomToken } from "../crypto";
import type { Db } from "../db";
import { concat, deriveKey, isPostQuantumBox, isPostQuantumKey, open, publicKeyOf, seal } from "../envelope";
import { postQuantumOn, PURPOSE } from "./keys";
import { startSession, type Tokens } from "./sessions";

// The device code also makes a key pair. Approving seals the approver's private key to its public half,
// so only the CLI holding the device code can hand it to its new session.
// The device code is a random secret, so both halves can be derived from it.
const deviceKey = (deviceCode: string) => concat(deriveKey(deviceCode, PURPOSE.devicePostQuantum), deriveKey(deviceCode, PURPOSE.device));
const deviceBound = (userId: string) => `device|${userId}`;

export const DEVICE_CODE_SECONDS = 10 * 60;
export const DEVICE_POLL_SECONDS = 5;

// 32 letters, without I, O, 0 and 1, which are easy to misread.
const USER_CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

// DevicePending means the CLI isn't signed in yet: "authorization_pending", "access_denied" or "expired_token".
export class DevicePending extends Error {
  constructor(public reason: string) {
    super(reason);
  }
}

export async function startDeviceLogin(db: Db) {
  const deviceCode = randomToken();
  const deviceHash = await hashToken(deviceCode);
  const pair = deviceKey(deviceCode);
  const publicKey = publicKeyOf((await postQuantumOn(db)) ? pair : pair.subarray(32));
  let lastError: unknown;
  // User codes must be unique among live logins; on the rare clash, try another.
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = newUserCode();
    try {
      await db.exec(
        `INSERT INTO device_authorizations (device_code_hash, user_code, expires_at, device_public_key)
         VALUES ($1, $2, now() + make_interval(secs => $3), $4)`,
        [deviceHash, code, DEVICE_CODE_SECONDS, Buffer.from(publicKey)],
      );
      return { deviceCode, userCode: `${code.slice(0, 4)}-${code.slice(4)}` };
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

export async function approveDeviceLogin(db: Db, userCode: string, userId: string, userKey: Uint8Array | null = null): Promise<boolean> {
  const code = normalizeUserCode(userCode);
  const row = await db.one(
    `SELECT device_public_key FROM device_authorizations WHERE user_code = $1 AND status = 'pending' AND expires_at > now()`, [code],
  );
  if (!row) return false;
  // A post-quantum key never goes into an X25519 box, which a request started before the switch would need.
  const fits = userKey && row.device_public_key && (userKey.length === 32 || isPostQuantumKey(row.device_public_key));
  const sealed = fits
    ? Buffer.from(await seal(new Uint8Array(row.device_public_key), userKey, deviceBound(userId))) : null;
  const changed = await db.exec(
    `UPDATE device_authorizations SET status = 'approved', user_id = $2, approved_at = now(), user_key_sealed = $3
      WHERE user_code = $1 AND status = 'pending' AND expires_at > now()`,
    [code, userId, sealed],
  );
  return changed > 0;
}

export async function denyDeviceLogin(db: Db, userCode: string): Promise<boolean> {
  const changed = await db.exec(
    `UPDATE device_authorizations SET status = 'denied'
      WHERE user_code = $1 AND status = 'pending' AND expires_at > now()`,
    [normalizeUserCode(userCode)],
  );
  return changed > 0;
}

// finishDeviceLogin returns tokens once approved, and marks the code used so it signs in only once.
// With clientCrypto the sealed box goes back to the CLI unopened and the session carries no key: the CLI
// unwraps its own key instead of the server doing it. A CLI from before X-Wing can't open the box, so the
// server opens it into the session instead.
export async function finishDeviceLogin(db: Db, deviceCode: string, clientCrypto = false, knowsXWing = false): Promise<Tokens & { userId?: string; userKeySealed?: string }> {
  const hash = await hashToken(deviceCode);
  const redeemed = await db.transaction(async (tx) => {
    const row = await tx.one(
      `SELECT id, status, user_id, user_key_sealed, expires_at < now() AS expired
         FROM device_authorizations WHERE device_code_hash = $1 FOR UPDATE`,
      [hash],
    );
    if (!row) throw new Error("device code not found");
    if (row.expired) throw new DevicePending("expired_token");
    if (row.status === "pending" || (row.status === "approved" && !row.user_id)) throw new DevicePending("authorization_pending");
    if (row.status === "denied") throw new DevicePending("access_denied");
    if (row.status !== "approved") throw new DevicePending("expired_token"); // already redeemed
    await tx.exec(`UPDATE device_authorizations SET status = 'redeemed', user_key_sealed = NULL WHERE id = $1`, [row.id]);
    return { id: row.user_id as string, sealed: row.user_key_sealed as Uint8Array | null };
  });
  if (clientCrypto && (knowsXWing || !redeemed.sealed || !isPostQuantumBox(redeemed.sealed))) {
    const tokens = await startSession(db, redeemed.id);
    return redeemed.sealed
      ? { ...tokens, userId: redeemed.id, userKeySealed: Buffer.from(redeemed.sealed).toString("base64") }
      : tokens;
  }
  const userKey = redeemed.sealed ? await open(deviceKey(deviceCode), redeemed.sealed, deviceBound(redeemed.id)).catch(() => null) : null;
  return startSession(db, redeemed.id, { userKey });
}

function newUserCode(): string {
  let code = "";
  for (let i = 0; i < 8; i++) code += USER_CODE_LETTERS[randomBelow(USER_CODE_LETTERS.length)];
  return code;
}

// normalizeUserCode turns "wxyz-abcd" or "WXYZ ABCD" into "WXYZABCD".
export function normalizeUserCode(typed: string): string {
  return [...typed.toUpperCase()].filter((ch) => USER_CODE_LETTERS.includes(ch)).join("");
}
