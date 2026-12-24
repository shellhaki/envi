// Access and refresh tokens. Only their SHA-256 hashes are stored, with the user's private key wrapped by
// keys derived from each token, so only someone holding a token can unwrap it.

import { hashToken, randomToken } from "../crypto";
import type { Db, Queryable } from "../db";
import { deriveKey, unwrap, wrap } from "../envelope";
import { currentUserKey, PURPOSE } from "./keys";

export const ACCESS_TOKEN_SECONDS = 15 * 60;
export const REFRESH_TOKEN_SECONDS = 30 * 24 * 60 * 60;

export type Tokens = { access: string; refresh: string };

// A refresh token redeemed again within this many seconds of its rotation still works, when the session
// that rotation made is alive. Legitimate parallel clients (multiple tabs, prefetches, multiple instances
// / Workers, deploy queueing) present the same spent token within minutes, so the grace covers that burst
// window; without this the loser signs the person out.
export const REFRESH_GRACE_SECONDS = 600;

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
// person or API key), and only that one second redemption: it is recorded on the first replacement
// (its replaced_by, which a live session otherwise has as NULL until it rotates) and further
// redemptions are rejected. Later reuse is logged and rejected only, without revoking the successor
// chain (see below). A session from an API key never outlives that key: the key row is
// locked and rechecked here, and an expired or revoked key ends the session instead of rolling it
// forward. Revocations on a rejected redemption must commit, so they return null from the
// transaction and throw only after it has committed (throwing inside would roll them back).
export async function refreshSession(db: Db, refreshToken: string): Promise<Tokens & { userId: string; startedAt: Date; fromApiKey: boolean }> {
  const hash = await hashToken(refreshToken);
  const tokens = await db.transaction(async (tx) => {
    const peek = await tx.one(`SELECT api_key_id FROM sessions WHERE refresh_token_hash = $1`, [hash]);
    let keyDead = false;
    if (peek?.api_key_id) {
      const key = await tx.one(
        `SELECT revoked_at IS NOT NULL AS revoked, (expires_at IS NOT NULL AND expires_at <= now()) AS expired
           FROM api_tokens WHERE id = $1 FOR UPDATE`,
        [peek.api_key_id],
      );
      keyDead = !key || key.revoked || key.expired;
    }
    const row = await tx.one(
      `SELECT s.id, s.user_id, s.permission, s.api_key_id, s.created_at, s.revoked_at, s.replaced_by, s.user_key_by_refresh,
              (s.revoked_at > now() - make_interval(secs => $2)
                AND EXISTS (SELECT 1 FROM sessions n WHERE n.id = s.replaced_by AND n.revoked_at IS NULL AND n.expires_at > now())) AS in_grace
         FROM sessions s
        WHERE s.refresh_token_hash = $1 AND s.expires_at > now()
          FOR UPDATE OF s`,
      [hash, REFRESH_GRACE_SECONDS],
    );
    if (!row) throw new Error("invalid refresh token");
    // in_grace came from the locking statement's snapshot, which a concurrent rotation that
    // committed while this one waited on the row lock may not be in. Recheck the replacement's
    // liveness as its own statement before treating this as post-grace reuse.
    let inGrace = Boolean(row.in_grace);
    if (row.revoked_at && !inGrace && row.replaced_by) {
      const repl = await tx.one(
        `SELECT (revoked_at IS NULL AND expires_at > now()) AS alive FROM sessions WHERE id = $1`,
        [row.replaced_by],
      );
      inGrace = Boolean(repl?.alive) && new Date(row.revoked_at).getTime() > Date.now() - REFRESH_GRACE_SECONDS * 1000;
    }
    if (keyDead) {
      // A dead API key ends the session and its chain even when the presented token is already spent:
      // checked before the post-grace return below so that combination cannot slip through.
      await tx.exec(
        `UPDATE sessions SET revoked_at = now(), user_key_by_access = NULL, user_key_by_refresh = NULL
          WHERE id = $1 AND revoked_at IS NULL`,
        [row.id],
      );
      await revokeChain(tx, row.replaced_by);
      return null;
    }
    if (row.revoked_at && !inGrace) {
      console.warn(`refresh token reused for session ${row.id}`);
      // Reuse after grace with a live successor chain is treated as a late legitimate presentation, not
      // theft — revoking the family punished the legitimate user; the attacker gains nothing either way
      // because rejection mints no tokens.
      return null;
    }
    if (row.revoked_at) {
      // The one grace redemption, already spent: the first replacement points at the session it made.
      // Checked as its own statement, after the row lock above, so a concurrent redemption that
      // committed first is seen. Rejecting here rolls back only this attempt; the two live
      // sessions from the bounded grace are untouched.
      const spent = await tx.one(
        `SELECT EXISTS (SELECT 1 FROM sessions n WHERE n.id = $1 AND n.replaced_by IS NOT NULL) AS used`,
        [row.replaced_by],
      );
      if (spent?.used) throw new Error("invalid refresh token");
    }
    const held = await userKeyFromToken(row.user_id, refreshToken, row.user_key_by_refresh);
    const userKey = held && (await currentUserKey(tx, row.user_id, held));
    const next = await insertSession(tx, row.user_id, row.permission ?? "", row.api_key_id ?? "", userKey);
    if (!row.revoked_at) {
      await tx.exec(`UPDATE sessions SET revoked_at = now(), replaced_by = $2 WHERE id = $1`, [row.id, next.id]);
    } else if (row.replaced_by) {
      await tx.exec(`UPDATE sessions SET replaced_by = $2 WHERE id = $1`, [row.replaced_by, next.id]);
    }
    return { access: next.access, refresh: next.refresh, userId: row.user_id as string, startedAt: new Date(row.created_at), fromApiKey: Boolean(row.api_key_id) };
  });
  if (!tokens) throw new Error("invalid refresh token");
  return tokens;
}

// revokeChain revokes the session replaced_by points at and every session chained from it
// (the bounded grace session included, via the first replacement's replaced_by).
async function revokeChain(tx: Queryable, id: unknown): Promise<void> {
  let current = id as string | null;
  for (let i = 0; current && i < 100; i++) {
    const row = await tx.one(`SELECT revoked_at, replaced_by FROM sessions WHERE id = $1 FOR UPDATE`, [current]);
    if (!row) return;
    if (!row.revoked_at) {
      await tx.exec(
        `UPDATE sessions SET revoked_at = now(), user_key_by_access = NULL, user_key_by_refresh = NULL WHERE id = $1`,
        [current],
      );
    }
    current = row.replaced_by ?? null;
  }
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
    `SELECT s.user_id, s.permission, s.user_key_by_access FROM sessions s
       LEFT JOIN api_tokens at ON at.id = s.api_key_id
      WHERE s.access_token_hash = $1 AND s.revoked_at IS NULL AND s.access_expires_at > now()
        AND (s.api_key_id IS NULL OR (at.id IS NOT NULL AND at.revoked_at IS NULL AND (at.expires_at IS NULL OR at.expires_at > now())))`,
    [await hashToken(accessToken)],
  );
  if (!row) return undefined;
  const held = await userKeyFromToken(row.user_id, accessToken, row.user_key_by_access);
  return {
    userId: row.user_id as string,
    permission: (row.permission ?? "") as string,
    userKey: held && (await currentUserKey(db, row.user_id, held)),
  };
}

export function tokensReply(tokens: Tokens) {
  return { access_token: tokens.access, refresh_token: tokens.refresh, expires_in: ACCESS_TOKEN_SECONDS };
}
