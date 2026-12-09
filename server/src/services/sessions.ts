// Access and refresh tokens. Only their SHA-256 hashes are stored.

import { hashToken, randomToken } from "../crypto";
import type { Db, Queryable } from "../db";

export const ACCESS_TOKEN_SECONDS = 15 * 60;
export const REFRESH_TOKEN_SECONDS = 30 * 24 * 60 * 60;

export type Tokens = { access: string; refresh: string };

// A refresh token redeemed again within this many seconds of its rotation still works, when the session
// that rotation made is alive. Two requests (two Workers instances, the CLI and the Mac app) often refresh
// the same token at once; without this the loser signs the person out.
export const REFRESH_GRACE_SECONDS = 30;

// startSession creates an access and refresh token pair. A permission caps what the session may do (API keys).
export async function startSession(db: Queryable, userId: string, permission = "", apiKeyId = ""): Promise<Tokens> {
  const { access, refresh } = await insertSession(db, userId, permission, apiKeyId);
  return { access, refresh };
}

async function insertSession(db: Queryable, userId: string, permission: string, apiKeyId: string) {
  const access = randomToken();
  const refresh = randomToken();
  const row = await db.one(
    `INSERT INTO sessions (user_id, refresh_token_hash, access_token_hash, access_expires_at, expires_at, permission, api_key_id)
     VALUES ($1, $2, $3, now() + make_interval(secs => $4), now() + make_interval(secs => $5), $6, $7)
     RETURNING id`,
    [userId, await hashToken(refresh), await hashToken(access), ACCESS_TOKEN_SECONDS, REFRESH_TOKEN_SECONDS, permission || null, apiKeyId || null],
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
      `SELECT s.id, s.user_id, s.permission, s.api_key_id, s.revoked_at,
              (s.revoked_at > now() - make_interval(secs => $2)
                AND EXISTS (SELECT 1 FROM sessions n WHERE n.id = s.replaced_by AND n.revoked_at IS NULL AND n.expires_at > now())) AS in_grace
         FROM sessions s
        WHERE s.refresh_token_hash = $1 AND s.expires_at > now()
          FOR UPDATE OF s`,
      [hash, REFRESH_GRACE_SECONDS],
    );
    if (row?.revoked_at && !row.in_grace) console.warn(`refresh token reused for session ${row.id}`);
    if (!row || (row.revoked_at && !row.in_grace)) throw new Error("invalid refresh token");
    const next = await insertSession(tx, row.user_id, row.permission ?? "", row.api_key_id ?? "");
    if (!row.revoked_at) {
      await tx.exec(`UPDATE sessions SET revoked_at = now(), replaced_by = $2 WHERE id = $1`, [row.id, next.id]);
    }
    return { access: next.access, refresh: next.refresh };
  });
}

// endSession revokes the session a refresh token belongs to. An unknown or already revoked token throws.
export async function endSession(db: Db, refreshToken: string): Promise<void> {
  const changed = await db.exec(
    `UPDATE sessions SET revoked_at = now() WHERE refresh_token_hash = $1 AND revoked_at IS NULL`,
    [await hashToken(refreshToken)],
  );
  if (changed === 0) throw new Error("invalid refresh token");
}

// userForAccessToken returns who an access token belongs to and its permission ceiling ("" for none).
export async function userForAccessToken(db: Db, accessToken: string) {
  const row = await db.one(
    `SELECT user_id, permission FROM sessions
      WHERE access_token_hash = $1 AND revoked_at IS NULL AND access_expires_at > now()`,
    [await hashToken(accessToken)],
  );
  if (!row) return undefined;
  return { userId: row.user_id as string, permission: (row.permission ?? "") as string };
}

export function tokensReply(tokens: Tokens) {
  return { access_token: tokens.access, refresh_token: tokens.refresh, expires_in: ACCESS_TOKEN_SECONDS };
}
