// Access and refresh tokens. Only their SHA-256 hashes are stored, with the user's private key wrapped by
// keys derived from each token, so only someone holding a token can unwrap it.

import { hashToken, randomToken } from "../crypto";
import type { Db, Queryable } from "../db";
import { deriveKey, unwrap, wrap } from "../envelope";
import { PURPOSE } from "./keys";

export const ACCESS_TOKEN_SECONDS = 15 * 60;
export const REFRESH_TOKEN_SECONDS = 30 * 24 * 60 * 60;

export type Tokens = { access: string; refresh: string };

// A refresh token redeemed again within this many seconds of its rotation still works, when the session
// that rotation made is alive. Two requests (two Workers instances, the CLI and the Mac app) often refresh
// the same token at once; without this the loser signs the person out.
export const REFRESH_GRACE_SECONDS = 30;

export type SessionOptions = { permission?: string; apiKeyId?: string; userKey?: Uint8Array | null };

// startSession creates an access and refresh token pair. A permission caps what the session may do (API
// keys). userKey is the person's private key, when the sign-in produced it (a password or an API key).
export async function startSession(db: Queryable, userId: string, options: SessionOptions = {}): Promise<Tokens> {
  const { access, refresh } = await insertSession(db, userId, options.permission ?? "", options.apiKeyId ?? "", options.userKey ?? null);
  return { access, refresh };
}

const sessionBound = (userId: string) => `session|${userId}`;

// userKeyFromToken unwraps the private key a session holds, with the token that came with the request.
export async function userKeyFromToken(userId: string, token: string, wrapped: Uint8Array | null): Promise<Uint8Array | null> {
  if (!wrapped) return null;
  try {
    return await unwrap(deriveKey(token, PURPOSE.session), wrapped, sessionBound(userId));
  } catch {
    return null;
  }
}

async function insertSession(db: Queryable, userId: string, permission: string, apiKeyId: string, userKey: Uint8Array | null) {
  const access = randomToken();
  const refresh = randomToken();
  const byToken = async (token: string) =>
    userKey ? Buffer.from(await wrap(deriveKey(token, PURPOSE.session), userKey, sessionBound(userId))) : null;
  const row = await db.one(
    `INSERT INTO sessions (user_id, refresh_token_hash, access_token_hash, access_expires_at, expires_at, permission, api_key_id,
                           user_key_by_access, user_key_by_refresh)
     VALUES ($1, $2, $3, now() + make_interval(secs => $4), now() + make_interval(secs => $5), $6, $7, $8, $9)
     RETURNING id`,
    [userId, await hashToken(refresh), await hashToken(access), ACCESS_TOKEN_SECONDS, REFRESH_TOKEN_SECONDS, permission || null, apiKeyId || null,
      await byToken(access), await byToken(refresh)],
  );
  return { id: row!.id as string, access, refresh };
}

// refreshSession swaps a refresh token for a new pair. Each refresh token works once: the old one is revoked
// and the new pair created in the same transaction. Within the grace window a second redemption gets its
// own new pair, as long as the first one's session is still alive (not logged out, not revoked with the
// person or API key). Later reuse is logged, since it can mean the token was copied.
export async function refreshSession(db: Db, refreshToken: string): Promise<Tokens> {
  const hash = await hashToken(refreshToken);
  return db.transaction(async (tx) => {
    const row = await tx.one(
      `SELECT s.id, s.user_id, s.permission, s.api_key_id, s.revoked_at, s.user_key_by_refresh,
              (s.revoked_at > now() - make_interval(secs => $2)
                AND EXISTS (SELECT 1 FROM sessions n WHERE n.id = s.replaced_by AND n.revoked_at IS NULL AND n.expires_at > now())) AS in_grace
         FROM sessions s
        WHERE s.refresh_token_hash = $1 AND s.expires_at > now()
          FOR UPDATE OF s`,
      [hash, REFRESH_GRACE_SECONDS],
    );
    if (row?.revoked_at && !row.in_grace) console.warn(`refresh token reused for session ${row.id}`);
    if (!row || (row.revoked_at && !row.in_grace)) throw new Error("invalid refresh token");
    const userKey = await userKeyFromToken(row.user_id, refreshToken, row.user_key_by_refresh);
    const next = await insertSession(tx, row.user_id, row.permission ?? "", row.api_key_id ?? "", userKey);
    if (!row.revoked_at) {
      await tx.exec(`UPDATE sessions SET revoked_at = now(), replaced_by = $2 WHERE id = $1`, [row.id, next.id]);
    }
    return { access: next.access, refresh: next.refresh };
  });
}

// endAllSessions signs a person out everywhere (a password reset, the switch to data keys).
export async function endAllSessions(db: Queryable, userId: string): Promise<void> {
  await db.exec(
    `UPDATE sessions SET revoked_at = now(), user_key_by_access = NULL, user_key_by_refresh = NULL
      WHERE user_id = $1 AND revoked_at IS NULL`,
    [userId],
  );
}

// endSession revokes the session a refresh token belongs to. An unknown or already revoked token throws.
export async function endSession(db: Db, refreshToken: string): Promise<void> {
  const changed = await db.exec(
    `UPDATE sessions SET revoked_at = now(), user_key_by_access = NULL, user_key_by_refresh = NULL
      WHERE refresh_token_hash = $1 AND revoked_at IS NULL`,
    [await hashToken(refreshToken)],
  );
  if (changed === 0) throw new Error("invalid refresh token");
}

// userForAccessToken returns who an access token belongs to and its permission ceiling ("" for none).
export async function userForAccessToken(db: Db, accessToken: string) {
  const row = await db.one(
    `SELECT user_id, permission, user_key_by_access FROM sessions
      WHERE access_token_hash = $1 AND revoked_at IS NULL AND access_expires_at > now()`,
    [await hashToken(accessToken)],
  );
  if (!row) return undefined;
  return {
    userId: row.user_id as string,
    permission: (row.permission ?? "") as string,
    userKey: await userKeyFromToken(row.user_id, accessToken, row.user_key_by_access),
  };
}

export function tokensReply(tokens: Tokens) {
  return { access_token: tokens.access, refresh_token: tokens.refresh, expires_in: ACCESS_TOKEN_SECONDS };
}
