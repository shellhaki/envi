// Personal API keys, which a user exchanges for a session instead of signing in through a browser.
// They live in api_tokens with user_id set (service tokens use service_identity_id instead).

import { hashToken, randomToken } from "../crypto";
import { deriveKey, unwrap, wrap } from "../envelope";
import { currentUserKey, PURPOSE } from "./keys";
import { isInvalidText, type Db } from "../db";
import { Invalid, NotFound } from "../errors";

// PREFIX makes a leaked key easy to recognise and to scan for.
export const PREFIX = "envi_";
export const DEFAULT_LIFETIME_SECONDS = 90 * 24 * 60 * 60;

export type Key = {
  id: string;
  name: string;
  permission: string;
  secret?: string; // only on create; never stored
  expires_at: Date | null;
  last_used_at: Date | null;
  created_at: Date;
};

const apiKeyBound = (userId: string) => `api-key|${userId}`;

// createKey makes a new key. A lifetime of 0 never expires. With the creator's private key (their session
// holds it), the key carries a copy wrapped by a key derived from itself, so its sessions can open data.
export async function createKey(
  db: Db, userId: string, rawName: string, permission: string, lifetimeSeconds: number, userKey: Uint8Array | null = null,
): Promise<Key> {
  const name = rawName.trim();
  if (!name) throw new Invalid("a name is required");
  if (!["read", "write", "manage"].includes(permission)) throw new Invalid(`permission must be "read", "write" or "manage"`);

  const secret = PREFIX + randomToken();
  const wrapped = userKey ? Buffer.from(await wrap(deriveKey(secret, PURPOSE.apiKey), userKey, apiKeyBound(userId))) : null;
  const row = await db.one(
    `INSERT INTO api_tokens (user_id, token_hash, name, permission, expires_at, user_key_wrapped)
     VALUES ($1, $2, $3, $4, CASE WHEN $5::float8 = 0 THEN NULL ELSE now() + make_interval(secs => $5::float8) END, $6)
     RETURNING id, expires_at, created_at`,
    [userId, await hashToken(secret), name, permission, lifetimeSeconds, wrapped],
  );
  return { id: row!.id, name, permission, secret, expires_at: row!.expires_at, last_used_at: null, created_at: row!.created_at };
}

// listKeys returns the user's keys, newest first. Revoked keys are left out; expired ones are kept.
export async function listKeys(db: Db, userId: string): Promise<Key[]> {
  return db.query<Key>(
    `SELECT id, coalesce(name, '') AS name, permission, expires_at, last_used_at, created_at
       FROM api_tokens
      WHERE user_id = $1 AND revoked_at IS NULL
      ORDER BY created_at DESC`,
    [userId],
  );
}

// revokeKey stops a key working and ends every session started from it.
export async function revokeKey(db: Db, userId: string, keyId: string): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      const changed = await tx.exec(
        `UPDATE api_tokens SET revoked_at = now() WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL`,
        [keyId, userId],
      );
      if (changed === 0) throw new NotFound("api key not found");
      await tx.exec(
        `UPDATE sessions SET revoked_at = now(), user_key_by_access = NULL, user_key_by_refresh = NULL WHERE api_key_id = $1 AND revoked_at IS NULL`,
        [keyId],
      );
    });
  } catch (err) {
    if (isInvalidText(err)) throw new NotFound("api key not found");
    throw err;
  }
}

// authenticateKey returns whose key it is and what it may do, and records that it was used.
export async function authenticateKey(db: Db, secret: string) {
  const row = await db.one(
    `SELECT user_id, permission, id, user_key_wrapped FROM api_tokens
      WHERE token_hash = $1 AND user_id IS NOT NULL AND revoked_at IS NULL
        AND (expires_at IS NULL OR expires_at > now())`,
    [await hashToken(secret)],
  );
  if (!row) return undefined;
  await db.exec(`UPDATE api_tokens SET last_used_at = now() WHERE id = $1`, [row.id]).catch(() => {});
  let userKey: Uint8Array | null = null;
  if (row.user_key_wrapped) {
    const wrapping = deriveKey(secret, PURPOSE.apiKey);
    const held = await unwrap(wrapping, row.user_key_wrapped, apiKeyBound(row.user_id)).catch(() => null);
    userKey = held && (await currentUserKey(db, row.user_id, held));
    if (held && userKey && userKey.length !== held.length) {
      await db.exec(`UPDATE api_tokens SET user_key_wrapped = $2 WHERE id = $1`, [row.id, Buffer.from(await wrap(wrapping, userKey, apiKeyBound(row.user_id)))]);
    }
  }
  return { userId: row.user_id as string, permission: row.permission as string, keyId: row.id as string, userKey };
}
