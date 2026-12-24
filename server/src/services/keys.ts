// Key pairs, data keys and their envelopes: who holds a key that opens which environment's values.
//
// Each environment (and each project's key-value store) has a data key. It is stored only inside
// envelopes: sealed to each member's public key, wrapped for each service token, and, until cutover,
// wrapped with the server key as escrow. A request opens the data key with what its caller holds: the
// user's private key (carried by their session), or a key derived from their service token.

import { aesCipher, type Cipher } from "../crypto";
import type { Db, Queryable } from "../db";
import type { Deps } from "../deps";
import { concat, deriveKey, isPostQuantumBox, isPostQuantumKey, newKeyPair, open, publicKeyOf, randomBytes, seal, unwrap, wrap } from "../envelope";
import { Conflict, DekRequired, Forbidden, KeyMissing, NotFound } from "../errors";

// The purposes keys are derived for. Changing one makes every key derived for it unreadable.
export const PURPOSE = {
  session: "envi/session-key/v1",
  token: "envi/token-key/v1",
  apiKey: "envi/api-key/v1",
  device: "envi/device-key/v1",
  devicePostQuantum: "envi/device-key/v2",
  recovery: "envi/recovery/v1",
  previous: "envi/previous-key/v1",
} as const;

// Who is asking: a person (with their private key when the session carries it) or a service token.
export type Who = { userId: string; userKey: Uint8Array | null; tokenId: string; tokenKey: Uint8Array | null };

export type Scope = { kind: "environment" | "project"; id: string };
export type Phase = "master" | "escrow" | "keys";

export const column = (scope: Scope) => (scope.kind === "environment" ? "environment_id" : "project_id");
export const envelopeBound = (scope: Scope, version: number) => `envelope|${scope.kind}|${scope.id}|${version}`;
// An agent's copy of an environment's data key, kept with its grant.
export const agentBound = (agent: string, envId: string, version: number) => `agent|${agent}|${envId}|${version}`;
// An authenticator app's secret, sealed to the person whose sign-in it guards.
export const totpBound = (userId: string) => `totp|${userId}`;
const userKeyBound = (userId: string, how: string) => `user-key|${userId}|${how}`;

// postQuantumOn says whether new key pairs use X-Wing. scripts/post-quantum.ts turns it on once every
// running server understands them. It is never turned off again.
export async function postQuantumOn(db: Queryable): Promise<boolean> {
  return Boolean((await db.one(`SELECT post_quantum FROM encryption_state WHERE id = 1`))?.post_quantum);
}

// --- user key pairs ------------------------------------------------------------

// createUserKeys makes a new key pair for a person, wraps the private half with their KEK and a new
// recovery key, and returns the recovery key (shown to them once). A key pair replaced this way takes
// its envelopes and two-factor secret with it: both were made for the old key.
export async function createUserKeys(db: Queryable, userId: string, kek: Uint8Array) {
  const pair = newKeyPair(await postQuantumOn(db));
  const recovery = randomBytes(32);
  await db.exec(`DELETE FROM key_envelopes WHERE user_id = $1`, [userId]);
  await db.exec(
    `UPDATE users SET totp_sealed = NULL, totp_pending_sealed = NULL, totp_enabled_at = NULL, totp_login_sealed = NULL WHERE id = $1`, [userId],
  );
  await db.exec(`DELETE FROM recovery_codes WHERE user_id = $1`, [userId]);
  await db.exec(
    `INSERT INTO user_keys (user_id, public_key, private_by_password, private_by_recovery) VALUES ($1, $2, $3, $4)
         ON CONFLICT (user_id) DO UPDATE SET public_key = EXCLUDED.public_key, private_by_password = EXCLUDED.private_by_password,
            private_by_recovery = EXCLUDED.private_by_recovery, private_by_previous = NULL, created_at = now()`,
    [
      userId, Buffer.from(pair.publicKey),
      Buffer.from(await wrap(kek, pair.privateKey, userKeyBound(userId, "password"))),
      Buffer.from(await wrap(deriveKey(recovery, PURPOSE.recovery), pair.privateKey, userKeyBound(userId, "recovery"))),
    ],
  );
  return { privateKey: pair.privateKey, recoveryKey: formatRecoveryKey(recovery) };
}

// currentUserKey returns a person's post-quantum private key, given the X25519 one an older session, API key,
// password or recovery key still holds. The first time, it makes the new key.
//
// The new key is random, never derived from the old one: a quantum computer could work the old private key
// out from its public half, and then anything derived from it. The new key is stored wrapped by the old one,
// so nobody has to sign in again, and the old public key is deleted here. Someone would need an older copy
// of the database, a newer copy and a quantum computer to follow that step.
//
// If anything goes wrong the old key is returned, and keeps opening what it always opened.
export async function currentUserKey(db: Queryable, userId: string, key: Uint8Array): Promise<Uint8Array> {
  if (key.length !== 32) return key;
  try {
    const read = () => db.one(`SELECT public_key, private_by_previous FROM user_keys WHERE user_id = $1`, [userId]);
    let row = await read();
    if (!row) return key;
    if (!isPostQuantumKey(row.public_key)) {
      const oldPublic = publicKeyOf(key);
      if (!oldPublic.every((byte, i) => byte === row!.public_key[i]) || !(await postQuantumOn(db))) return key;
      const next = concat(randomBytes(32), key);
      const changed = await db.exec(
        `UPDATE user_keys SET public_key = $2, private_by_previous = $3 WHERE user_id = $1 AND public_key = $4`,
        [
          userId, Buffer.from(publicKeyOf(next)),
          Buffer.from(await wrap(deriveKey(key, PURPOSE.previous), next, userKeyBound(userId, "previous"))), Buffer.from(oldPublic),
        ],
      );
      if (changed) {
        await resealTotp(db, userId, next);
        return next;
      }
      row = await read(); // Another request upgraded it first.
    }
    if (!row?.private_by_previous) return key;
    return await unwrap(deriveKey(key, PURPOSE.previous), row.private_by_previous, userKeyBound(userId, "previous"));
  } catch (err) {
    console.error(`upgrading a user key failed: ${(err as Error).message}`);
    return key;
  }
}

// resealTotp moves the two-step sign-in secret into a post-quantum box. If it can't, the old box still opens.
async function resealTotp(db: Queryable, userId: string, userKey: Uint8Array) {
  const row = await db.one(`SELECT totp_sealed FROM users WHERE id = $1`, [userId]);
  if (!row?.totp_sealed || isPostQuantumBox(row.totp_sealed)) return;
  const secret = await open(userKey, row.totp_sealed, totpBound(userId)).catch(() => null);
  if (!secret) return;
  await db.exec(`UPDATE users SET totp_sealed = $2 WHERE id = $1 AND totp_sealed = $3`, [
    userId, Buffer.from(await seal(publicKeyOf(userKey), secret, totpBound(userId))), row.totp_sealed,
  ]);
}

// previousKeyBox is the box that takes a client from the X25519 key it cached to the current one.
export async function previousKeyBox(db: Queryable, userId: string): Promise<Uint8Array | null> {
  const row = await db.one(`SELECT private_by_previous FROM user_keys WHERE user_id = $1`, [userId]);
  return row?.private_by_previous ? new Uint8Array(row.private_by_previous) : null;
}

export async function hasUserKeys(db: Queryable, userId: string): Promise<boolean> {
  return Boolean(await db.one(`SELECT 1 FROM user_keys WHERE user_id = $1`, [userId]));
}

// openUserKey unwraps a person's private key with their KEK. null: they have no key pair. A wrong KEK
// throws Forbidden.
export async function openUserKey(db: Queryable, userId: string, kek: Uint8Array): Promise<Uint8Array | null> {
  const row = await db.one(`SELECT private_by_password FROM user_keys WHERE user_id = $1`, [userId]);
  if (!row) return null;
  let stored: Uint8Array;
  try {
    stored = await unwrap(kek, row.private_by_password, userKeyBound(userId, "password"));
  } catch {
    throw new Forbidden("the password key doesn't open this account's key");
  }
  const key = await currentUserKey(db, userId, stored);
  if (key.length !== stored.length) await rewrapUserKey(db, userId, key, kek);
  return key;
}

// openWithRecoveryKey unwraps a person's private key with the recovery key they saved.
export async function openWithRecoveryKey(db: Queryable, userId: string, recoveryKey: string): Promise<Uint8Array> {
  const row = await db.one(`SELECT private_by_recovery FROM user_keys WHERE user_id = $1`, [userId]);
  const raw = parseRecoveryKey(recoveryKey);
  if (!row?.private_by_recovery || !raw) throw new Forbidden("that recovery key doesn't match this account");
  let stored: Uint8Array;
  try {
    stored = await unwrap(deriveKey(raw, PURPOSE.recovery), row.private_by_recovery, userKeyBound(userId, "recovery"));
  } catch {
    throw new Forbidden("that recovery key doesn't match this account");
  }
  return currentUserKey(db, userId, stored);
}

// rewrapUserKey stores the private key under a new KEK (a changed password).
export async function rewrapUserKey(db: Queryable, userId: string, privateKey: Uint8Array, kek: Uint8Array) {
  await db.exec(`UPDATE user_keys SET private_by_password = $2 WHERE user_id = $1`, [
    userId, Buffer.from(await wrap(kek, privateKey, userKeyBound(userId, "password"))),
  ]);
}

// newRecoveryKey replaces the recovery key; the old one stops working.
export async function newRecoveryKey(db: Queryable, userId: string, privateKey: Uint8Array): Promise<string> {
  const recovery = randomBytes(32);
  await db.exec(`UPDATE user_keys SET private_by_recovery = $2 WHERE user_id = $1`, [
    userId, Buffer.from(await wrap(deriveKey(recovery, PURPOSE.recovery), privateKey, userKeyBound(userId, "recovery"))),
  ]);
  return formatRecoveryKey(recovery);
}

export async function userPublicKey(db: Queryable, userId: string): Promise<Uint8Array | null> {
  const row = await db.one(`SELECT public_key FROM user_keys WHERE user_id = $1`, [userId]);
  return row ? new Uint8Array(row.public_key) : null;
}

// Recovery keys are 32 random bytes in base32, in groups of four: easy to print and to type back.
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32(bytes: Uint8Array): string {
  let bits = 0, value = 0, out = "";
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

export function fromBase32(typed: string): Uint8Array | null {
  const clean = typed.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    value = (value << 5) | BASE32.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

export const formatRecoveryKey = (raw: Uint8Array) => base32(raw).match(/.{1,4}/g)!.join("-");

function parseRecoveryKey(typed: string): Uint8Array | null {
  const raw = fromBase32(typed);
  return raw && raw.length === 32 ? raw : null;
}

// --- data keys -------------------------------------------------------------------

export async function phase(db: Queryable): Promise<Phase> {
  const row = await db.one(`SELECT phase FROM encryption_state WHERE id = 1`);
  return (row?.phase ?? "master") as Phase;
}

export async function scopeState(db: Queryable, scope: Scope, lock = false) {
  const sql = scope.kind === "environment"
    ? `SELECT encryption, key_version, pq_key_version FROM environments WHERE id = $1`
    : `SELECT kv_encryption AS encryption, kv_key_version AS key_version, kv_pq_key_version AS pq_key_version FROM projects WHERE id = $1`;
  const row = await db.one(sql + (lock ? " FOR UPDATE" : ""), [scope.id]);
  if (!row) throw new NotFound(`${scope.kind} not found`);
  return { encryption: row.encryption as "master" | "dek", version: Number(row.key_version), pqVersion: Number(row.pq_key_version) };
}

async function isEmpty(db: Queryable, scope: Scope): Promise<boolean> {
  const sql = scope.kind === "environment"
    ? `SELECT NOT EXISTS (SELECT 1 FROM secrets WHERE environment_id = $1) AS empty`
    : `SELECT NOT EXISTS (SELECT 1 FROM kv_entries WHERE project_id = $1) AS empty`;
  return Boolean((await db.one(sql, [scope.id]))?.empty);
}

// cipherFor returns the cipher for a scope's values. Call it only after checking that `who` may read
// (or, with forWrite, write) the scope: it gives `who` an envelope of their own when they lack one.
//
// A scope still on the server key is read with it. Its first write after the move has started (and only
// while it is empty) gives it a data key instead; the re-encryption script moves the rest.
//
// The cipher's `mark` says which key it is ("master" or "dek:<version>"). Writers compare it with the row
// they lock (markOf), so a scope moved in between is noticed and the work retried (ScopeMoved).
export type ScopeCipher = Cipher & { mark: string };

export async function cipherFor(deps: Deps, who: Who, scope: Scope, forWrite = false): Promise<ScopeCipher> {
  const state = await scopeState(deps.db, scope);
  if (state.encryption === "master") {
    if (!forWrite || (await phase(deps.db)) === "master" || !(await isEmpty(deps.db, scope))) return { ...deps.cipher, mark: "master" };
    const started = await startDataKey(deps, who, scope);
    if (started) return { ...(await aesCipher(started, true)), mark: "dek:1" };
    return cipherFor(deps, who, scope, false);
  }
  return { ...(await aesCipher(await openDataKey(deps, who, scope, state.version), true)), mark: `dek:${state.version}` };
}

export const markOf = (row: { encryption: string; key_version: number | string }) =>
  row.encryption === "dek" ? `dek:${Number(row.key_version)}` : "master";

export class ScopeMoved extends Error {}

// withCipher runs work with a scope's cipher, again (twice at most) if the scope moved meanwhile.
export async function withCipher<T>(deps: Deps, who: Who, scope: Scope, forWrite: boolean, work: (cipher: ScopeCipher) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const cipher = await cipherFor(deps, who, scope, forWrite);
    try {
      return await work(cipher);
    } catch (err) {
      if (!(err instanceof ScopeMoved) || attempt >= 2) throw err;
    }
  }
}

// The value boxes are bound to where they belong, so a box copied to another row fails to open.
export const secretBound = (envId: string, key: string) => `secret|${envId}|${key}`;
export const kvBound = (projectId: string, key: string) => `kv|${projectId}|${key}`;

// startDataKey gives an empty scope its first data key. null: someone else got there first.
async function startDataKey(deps: Deps, who: Who, scope: Scope): Promise<Uint8Array | null> {
  return deps.db.transaction(async (tx) => {
    const state = await scopeState(tx, scope, true);
    if (state.encryption !== "master" || !(await isEmpty(tx, scope))) return null;
    const current = await phase(tx);
    const dek = randomBytes(32);
    let given = 0;
    if (current === "escrow" && deps.config.encryptionKey) given += await putEnvelope(tx, scope, 1, { escrow: true }, await escrowBox(deps, scope, 1, dek));
    if (await postQuantumOn(tx)) await setPostQuantumVersion(tx, scope, 1);
    if (who.userId && who.userKey) given += await sealToPerson(tx, scope, 1, who.userId, publicKeyOf(who.userKey), dek);
    if (who.tokenId && who.tokenKey) given += await putEnvelope(tx, scope, 1, { tokenId: who.tokenId }, await wrap(who.tokenKey, dek, envelopeBound(scope, 1)));
    if (given === 0) throw new KeyMissing("sign in with your password to add values here");
    const sql = scope.kind === "environment"
      ? `UPDATE environments SET encryption = 'dek', key_version = 1 WHERE id = $1`
      : `UPDATE projects SET kv_encryption = 'dek', kv_key_version = 1 WHERE id = $1`;
    await tx.exec(sql, [scope.id]);
    return dek;
  });
}

// setPostQuantumVersion records that this version of a scope's data key has never been in an X25519 box.
// classicBoxMade takes that back, so the upgrade script replaces the data key again.
export async function setPostQuantumVersion(db: Queryable, scope: Scope, version: number) {
  await db.exec(scope.kind === "environment"
    ? `UPDATE environments SET pq_key_version = $2 WHERE id = $1`
    : `UPDATE projects SET kv_pq_key_version = $2 WHERE id = $1`, [scope.id, version]);
}
export const classicBoxMade = (db: Queryable, scope: Scope) => setPostQuantumVersion(db, scope, 0);

// sealToPerson makes someone's envelope. Returns 1 when it was stored, 0 when they already had one.
async function sealToPerson(db: Queryable, scope: Scope, version: number, userId: string, publicKey: Uint8Array, dek: Uint8Array): Promise<number> {
  if (!isPostQuantumKey(publicKey)) await classicBoxMade(db, scope);
  return putEnvelope(db, scope, version, { userId }, await seal(publicKey, dek, envelopeBound(scope, version)));
}

type Recipient = { userId?: string; tokenId?: string; escrow?: true };

export async function putEnvelope(db: Queryable, scope: Scope, version: number, to: Recipient, box: Uint8Array): Promise<number> {
  // Returns 1 when the envelope landed, 0 when one was already there. First writer wins on purpose:
  // an existing envelope (even a broken one) is never silently replaced, so a squat is visible as a
  // skip instead of corrupting someone's access.
  const row = await db.one(
    `INSERT INTO key_envelopes (${column(scope)}, key_version, user_id, api_token_id, sealed) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT DO NOTHING RETURNING 1 AS inserted`,
    [scope.id, version, to.userId ?? null, to.tokenId ?? null, Buffer.from(box)],
  );
  return row ? 1 : 0;
}

// upsertEnvelope stores a sealed box, replacing any envelope already there for that recipient.
// Used where the caller holds the data key (storeEnvelopes, shareDataKey): a garbage or stale box
// planted earlier must be replaceable, or the recipient is locked out for good. Atomic via the
// expression unique index on (scope, version, recipient).
async function upsertEnvelope(db: Queryable, scope: Scope, version: number, to: Recipient, box: Uint8Array): Promise<void> {
  await db.exec(
    `INSERT INTO key_envelopes (${column(scope)}, key_version, user_id, api_token_id, sealed) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (coalesce(environment_id, project_id), key_version, coalesce(user_id, api_token_id, '00000000-0000-0000-0000-000000000000'::uuid))
       DO UPDATE SET sealed = EXCLUDED.sealed`,
    [scope.id, version, to.userId ?? null, to.tokenId ?? null, Buffer.from(box)],
  );
}

export const masterBytes = (deps: Deps) => new TextEncoder().encode(deps.config.encryptionKey);

export async function escrowBox(deps: Deps, scope: Scope, version: number, dek: Uint8Array) {
  return wrap(masterBytes(deps), dek, envelopeBound(scope, version));
}

// openDataKey opens a scope's data key with what `who` holds, falling back to escrow while it exists.
// Opened through escrow, `who` gets an envelope of their own for next time.
export async function openDataKey(deps: Deps, who: Who, scope: Scope, version: number): Promise<Uint8Array> {
  const rows = await deps.db.query(
    `SELECT user_id, api_token_id, sealed FROM key_envelopes
      WHERE ${column(scope)} = $1 AND key_version = $2
        AND (user_id = $3 OR api_token_id = $4 OR (user_id IS NULL AND api_token_id IS NULL))`,
    [scope.id, version, who.userId || null, who.tokenId || null],
  );
  const bound = envelopeBound(scope, version);
  const mine = rows.find((r) => (who.userKey && r.user_id === who.userId) || (who.tokenKey && r.api_token_id === who.tokenId));
  if (mine) {
    try {
      const dek = mine.user_id ? await open(who.userKey!, mine.sealed, bound) : await unwrap(who.tokenKey!, mine.sealed, bound);
      if (who.userId) shareLater(deps, scope, version, dek);
      return dek;
    } catch {
      // A stale envelope (made for a key pair since replaced); escrow may still open it.
    }
  }
  const escrow = rows.find((r) => !r.user_id && !r.api_token_id);
  if (escrow && deps.config.encryptionKey) {
    const dek = await unwrap(masterBytes(deps), escrow.sealed, bound);
    if (who.userId && who.userKey) {
      await deps.db.exec(`DELETE FROM key_envelopes WHERE ${column(scope)} = $1 AND key_version = $2 AND user_id = $3`, [scope.id, version, who.userId]);
      await sealToPerson(deps.db, scope, version, who.userId, publicKeyOf(who.userKey), dek);
    } else if (who.tokenId && who.tokenKey) {
      await putEnvelope(deps.db, scope, version, { tokenId: who.tokenId }, await wrap(who.tokenKey, dek, bound));
    }
    if (who.userId) shareLater(deps, scope, version, dek);
    return dek;
  }
  if (who.tokenId) throw new KeyMissing("this token was made before its environment's key and can't open it; make a new token");
  if (!who.userKey) throw new KeyMissing("sign in with your password to open these values");
  throw new KeyMissing("you haven't been given this key yet; it's shared the next time a teammate with access opens it");
}

// missingEnvelopes lists readers of a scope who have a key pair but no envelope for the current version,
// so a client holding the data key can seal them one. Scopes still on the server key throw DekRequired.
export async function missingEnvelopes(
  db: Queryable, scope: Scope,
): Promise<{ version: number; missing: { userId: string; publicKey: Uint8Array }[] }> {
  const state = await scopeState(db, scope);
  if (state.encryption !== "dek") throw new DekRequired("this scope hasn't moved to data keys yet");
  const readers = await sealable(db, await db.query(readersSql(scope), [scope.id]));
  const have = new Set(
    (
      await db.query(
        `SELECT user_id FROM key_envelopes WHERE ${column(scope)} = $1 AND key_version = $2 AND user_id IS NOT NULL`,
        [scope.id, state.version],
      )
    ).map((r) => r.user_id as string),
  );
  return {
    version: state.version,
    missing: readers
      .filter((r) => !have.has(r.user_id as string))
      .map((r) => ({ userId: r.user_id as string, publicKey: new Uint8Array(r.public_key) })),
  };
}

// storeEnvelopes stores client-sealed DEK envelopes for readers of a scope. Boxes for people without
// access are skipped, and the count says so. These boxes are sealed to other users' keys, so nothing here
// opens them: a broken one surfaces only when its owner tries it. The audit event records who uploaded what.
export async function storeEnvelopes(
  db: Db, userId: string, scope: Scope, version: number, boxes: { userId: string; sealed: Uint8Array }[],
): Promise<{ stored: number; skipped: number }> {
  const state = await scopeState(db, scope);
  if (state.encryption !== "dek") throw new DekRequired("this scope hasn't moved to data keys yet");
  if (version !== state.version) throw new Conflict("the key moved; read again and retry");
  const readers = new Set((await db.query(readersSql(scope), [scope.id])).map((r) => r.user_id as string));
  // Revoked users are not pruned here: their envelopes linger, but every read is still allow-gated,
  // so a leftover envelope alone opens nothing. Rotation (not built yet) is what finally retires keys.
  const postQuantum = await postQuantumOn(db);
  let stored = 0, skipped = 0;
  for (const box of boxes) {
    if (!readers.has(box.userId) || (postQuantum && !isPostQuantumBox(box.sealed))) {
      skipped++;
      continue;
    }
    if (await putEnvelope(db, scope, version, { userId: box.userId }, Buffer.from(box.sealed))) stored++;
    else skipped++;
  }
  await db.exec(
    `INSERT INTO audit_events (org_id, actor_id, action, target_type, target_id, metadata)
     ${scope.kind === "environment"
      ? `SELECT p.org_id, $1, 'key.share', 'environment', $2, jsonb_build_object('envelopes', $3::int, 'skipped', $4::int)
           FROM environments e JOIN projects p ON p.id = e.project_id WHERE e.id = $2`
      : `SELECT p.org_id, $1, 'key.share', 'project', $2, jsonb_build_object('envelopes', $3::int, 'skipped', $4::int)
           FROM projects p WHERE p.id = $2`}`,
    [userId || null, scope.id, stored, skipped],
  );
  return { stored, skipped };
}

// giveToken wraps a scope's data key for a new service token, from the creator's own access.
export async function giveToken(deps: Deps, who: Who, scope: Scope, tokenId: string, token: string) {
  const state = await scopeState(deps.db, scope);
  if (state.encryption !== "dek") return;
  const dek = await openDataKey(deps, who, scope, state.version);
  await putEnvelope(deps.db, scope, state.version, { tokenId }, await wrap(deriveKey(token, PURPOSE.token), dek, envelopeBound(scope, state.version)));
}

// shareLater seals the data key to every member with access who has a key pair but no envelope, and
// drops the envelopes of people who no longer have access. At most once a minute per scope.
function shareLater(deps: Deps, scope: Scope, version: number, dek: Uint8Array) {
  deps.background((async () => {
    if ((await deps.redis.incr(`keys:shared:${scope.id}:${version}`, 60)) > 1) return;
    await shareDataKey(deps.db, scope, version, dek);
  })().catch((err) => console.error(`sharing a data key failed: ${(err as Error).message}`)));
}

// The people who may read a scope, with their public keys.
function readersSql(scope: Scope) {
  return scope.kind === "environment"
    ? `SELECT uk.user_id, uk.public_key FROM user_keys uk, environments e
        WHERE e.id = $1 AND (
          EXISTS (SELECT 1 FROM active_access_grants g WHERE g.subject_user_id = uk.user_id AND g.project_id = e.project_id
                     AND (g.environment_id = e.id OR (g.environment_id IS NULL AND NOT e.is_production)))
          OR EXISTS (SELECT 1 FROM projects p JOIN memberships m ON m.org_id = p.org_id
                      WHERE p.id = e.project_id AND m.user_id = uk.user_id AND (NOT e.is_production OR m.role IN ('owner', 'admin'))))`
    : `SELECT uk.user_id, uk.public_key FROM user_keys uk, projects p
        WHERE p.id = $1 AND (
          EXISTS (SELECT 1 FROM memberships m WHERE m.org_id = p.org_id AND m.user_id = uk.user_id)
          OR EXISTS (SELECT 1 FROM active_access_grants g WHERE g.project_id = p.id AND g.subject_user_id = uk.user_id))`;
}

// sealable leaves out people still on an X25519 key once post-quantum keys are on. They get a new key, and
// with it an envelope, the next time they use Envi.
async function sealable<T extends Record<string, any>>(db: Queryable, readers: T[]): Promise<T[]> {
  return (await postQuantumOn(db)) ? readers.filter((r) => isPostQuantumKey(r.public_key)) : readers;
}

export async function shareDataKey(db: Queryable, scope: Scope, version: number, dek: Uint8Array): Promise<number> {
  const readers = await db.query(readersSql(scope), [scope.id]);
  const have = new Set((await db.query(
    `SELECT user_id FROM key_envelopes WHERE ${column(scope)} = $1 AND key_version = $2 AND user_id IS NOT NULL`, [scope.id, version],
  )).map((r) => r.user_id as string));
  let sealed = 0;
  for (const r of await sealable(db, readers)) {
    if (have.has(r.user_id)) continue;
    await sealToPerson(db, scope, version, r.user_id, new Uint8Array(r.public_key), dek);
    sealed++;
  }
  const keep = readers.map((r) => r.user_id as string);
  await db.exec(
    `DELETE FROM key_envelopes WHERE ${column(scope)} = $1 AND user_id IS NOT NULL AND NOT (user_id = ANY($2::uuid[]))`,
    [scope.id, keep],
  );
  return sealed;
}

// --- moving a scope (the re-encryption script) -----------------------------------------

// moveScope re-encrypts everything in one scope from the server key to a new data key, inside the
// caller's transaction, checking every value before it returns. Returns counts, never values.
export async function moveScope(deps: Deps, tx: Queryable, scope: Scope): Promise<{ values: number; envelopes: number } | null> {
  const state = await scopeState(tx, scope, true);
  if (state.encryption === "dek") return null;
  const dek = randomBytes(32);
  const cipher = await aesCipher(dek, true);
  let values = 0;
  if (scope.kind === "environment") {
    const rows = await tx.query(
      `SELECT v.id, v.ciphertext, s.key_name FROM secret_versions v JOIN secrets s ON s.id = v.secret_id WHERE s.environment_id = $1`,
      [scope.id],
    );
    for (const row of rows) {
      const plain = await deps.cipher.open(row.ciphertext);
      const box = await cipher.seal(plain, secretBound(scope.id, row.key_name));
      if ((await cipher.open(box, secretBound(scope.id, row.key_name))) !== plain) throw new Error(`check failed for a value in ${scope.id}`);
      await tx.exec(`UPDATE secret_versions SET ciphertext = $2 WHERE id = $1`, [row.id, box]);
      values++;
    }
    await tx.exec(`UPDATE environments SET encryption = 'dek', key_version = 1 WHERE id = $1`, [scope.id]);
  } else {
    const rows = await tx.query(`SELECT id, ciphertext, key_name FROM kv_entries WHERE project_id = $1`, [scope.id]);
    for (const row of rows) {
      const plain = await deps.cipher.open(row.ciphertext);
      const box = await cipher.seal(plain, kvBound(scope.id, row.key_name));
      if ((await cipher.open(box, kvBound(scope.id, row.key_name))) !== plain) throw new Error(`check failed for a value in ${scope.id}`);
      await tx.exec(`UPDATE kv_entries SET ciphertext = $2 WHERE id = $1`, [row.id, box]);
      values++;
    }
    await tx.exec(`UPDATE projects SET kv_encryption = 'dek', kv_key_version = 1 WHERE id = $1`, [scope.id]);
  }
  await putEnvelope(tx, scope, 1, { escrow: true }, await escrowBox(deps, scope, 1, dek));
  const envelopes = await shareDataKey(tx, scope, 1, dek);
  return { values, envelopes };
}

// verifyScope opens a moved scope through escrow and checks every value decrypts. Returns the count, or
// -1 for a scope with no escrow copy (after cutover), which it can't check.
export async function verifyScope(deps: Deps, db: Db, scope: Scope): Promise<number> {
  const state = await scopeState(db, scope);
  if (state.encryption !== "dek") return 0;
  const escrow = await db.one(
    `SELECT sealed FROM key_envelopes WHERE ${column(scope)} = $1 AND key_version = $2 AND user_id IS NULL AND api_token_id IS NULL`,
    [scope.id, state.version],
  );
  if (!escrow) return -1;
  const cipher = await aesCipher(await unwrap(masterBytes(deps), escrow.sealed, envelopeBound(scope, state.version)), true);
  const rows = scope.kind === "environment"
    ? await db.query(`SELECT v.ciphertext, s.key_name FROM secret_versions v JOIN secrets s ON s.id = v.secret_id WHERE s.environment_id = $1`, [scope.id])
    : await db.query(`SELECT ciphertext, key_name FROM kv_entries WHERE project_id = $1`, [scope.id]);
  for (const row of rows) {
    await cipher.open(row.ciphertext, scope.kind === "environment" ? secretBound(scope.id, row.key_name) : kvBound(scope.id, row.key_name));
  }
  return rows.length;
}


