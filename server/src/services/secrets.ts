// Every value is stored encrypted. Each change adds a row to secret_versions and bumps the
// environment's revision, which is how two people writing at once are detected.

import { canRotate } from "./rotation";
import { randomBytes } from "node:crypto";
import type { Cipher } from "../crypto";
import type { Db, Queryable } from "../db";
import type { Deps } from "../deps";
import { Conflict, DekRequired, Invalid, KeyMissing, NotFound } from "../errors";
import { allow } from "./access";
import { markOf, ScopeMoved, secretBound, withCipher, type ScopeCipher, type Who } from "./keys";

const envScope = (envId: string) => ({ kind: "environment" as const, id: envId });

// checkMark stops work done with a cipher for a key the environment no longer uses.
function checkMark(cipher: ScopeCipher, row: Record<string, any> | undefined) {
  if (row && markOf(row as { encryption: string; key_version: number }) !== cipher.mark) throw new ScopeMoved();
}

export type Snapshot = { values: Record<string, string>; revision: number };

// snapshot returns all values and the revision, read together, and records one audit event.
export async function snapshot(deps: Deps, who: Who, envId: string): Promise<Snapshot> {
  const { db } = deps;
  const userId = who.userId;
  await allow(db, userId, envId, "read");
  return withCipher(deps, who, envScope(envId), false, (cipher) => db.transaction(async (tx) => {
    const env = await tx.one(`SELECT revision, encryption, key_version FROM environments WHERE id = $1 FOR SHARE`, [envId]);
    checkMark(cipher, env);
    await allow(tx, userId, envId, "read");
    const values = await readValues(tx, cipher, envId);
    await tx.exec(
      `INSERT INTO audit_events (org_id, actor_id, action, target_type, target_id, metadata)
       SELECT p.org_id, $1, 'secret.read', 'environment', $2, jsonb_build_object('secrets', $3::int)
         FROM environments e JOIN projects p ON p.id = e.project_id
        WHERE e.id = $2`,
      [userId, envId, Object.keys(values).length],
    );
    return { values, revision: Number(env!.revision) };
  }));
}

export type ClientSnapshot = { format: 1; keyVersion: number; values: Record<string, string>; revision: number; envelope: string };

// clientSnapshot reads every value as ciphertext plus the caller's own DEK envelope, for a client that
// decrypts locally. The server never opens the envelope; it only hands the caller the box sealed for them,
// and records the read as usual. Scopes still on the server key have no envelopes (DekRequired); callers
// with no envelope have KeyMissing, fixed by opening the environment once where the server still decrypts.
export async function clientSnapshot(deps: Deps, who: Who, envId: string): Promise<ClientSnapshot> {
  const { db } = deps;
  await allow(db, who.userId, envId, "read");
  return db.transaction(async (tx) => {
    const env = await tx.one(`SELECT revision, encryption, key_version FROM environments WHERE id = $1 FOR SHARE`, [envId]);
    if (!env) throw new NotFound("environment not found");
    await allow(tx, who.userId, envId, "read");
    if (env.encryption !== "dek") throw new DekRequired("this environment hasn't moved to data keys yet");
    const version = Number(env.key_version);
    const envelope = await tx.one(
      `SELECT sealed FROM key_envelopes WHERE environment_id = $1 AND key_version = $2 AND user_id = $3`,
      [envId, version, who.userId || null],
    );
    if (!envelope) throw new KeyMissing("no key envelope for you here yet; open this environment once in the dashboard, then try again");
    const rows = await tx.query(
      `SELECT s.key_name, v.ciphertext
         FROM secrets s
         JOIN secret_versions v ON v.id = s.current_version_id
        WHERE s.environment_id = $1 AND s.deleted_at IS NULL`,
      [envId],
    );
    // Null-prototype map: a secret literally named "__proto__" must come back as data, not vanish into the prototype.
    const values: Record<string, string> = Object.create(null);
    for (const row of rows) values[row.key_name as string] = Buffer.from(row.ciphertext as Uint8Array).toString("base64");
    await tx.exec(
      `INSERT INTO audit_events (org_id, actor_id, action, target_type, target_id, metadata)
       SELECT p.org_id, $1, 'secret.read', 'environment', $2, jsonb_build_object('secrets', $3::int)
         FROM environments e JOIN projects p ON p.id = e.project_id
        WHERE e.id = $2`,
      [who.userId, envId, rows.length],
    );
    return {
      format: 1 as const,
      keyVersion: version,
      values,
      revision: Number(env.revision),
      envelope: Buffer.from(envelope.sealed as Uint8Array).toString("base64"),
    };
  });
}

// snapshotForService reads values and revision in the same transaction for a service token,
// which is already bound to this environment, so the pair can never disagree.
export async function snapshotForService(deps: Deps, who: Who, serviceId: string, envId: string): Promise<Snapshot> {
  const { db } = deps;
  const snap = await withCipher(deps, who, envScope(envId), false, (cipher) => db.transaction(async (tx) => {
    const env = await tx.one(`SELECT revision, encryption, key_version FROM environments WHERE id = $1 FOR SHARE`, [envId]);
    if (!env) throw new NotFound("environment not found");
    checkMark(cipher, env);
    const values = await readValues(tx, cipher, envId);
    return { values, revision: Number(env.revision) };
  }));
  await db
    .exec(
      `INSERT INTO audit_events (org_id, action, target_type, target_id, metadata)
       SELECT p.org_id, 'secret.read', 'service_identity', $1, jsonb_build_object('environment_id', $2::uuid)
         FROM environments e JOIN projects p ON p.id = e.project_id
        WHERE e.id = $2`,
      [serviceId, envId],
    )
    .catch(() => {});
  return snap;
}

// readForService is a read by a service token, which is already bound to this environment.
export async function readForService(deps: Deps, who: Who, serviceId: string, envId: string): Promise<Record<string, string>> {
  return (await snapshotForService(deps, who, serviceId, envId)).values;
}

// readableRevision is the revision of an environment the user may read. Checking it costs no decryption
// and records no audit event, so a client can ask cheaply whether its copy is still current.
export async function readableRevision(db: Db, userId: string, envId: string): Promise<number> {
  await allow(db, userId, envId, "read");
  return revision(db, envId);
}

export async function revision(db: Db, envId: string): Promise<number> {
  const row = await db.one(`SELECT revision FROM environments WHERE id = $1`, [envId]);
  if (!row) throw new NotFound("environment not found");
  return Number(row.revision);
}

// Limits on one write, so a single request can't fill the database or hold a transaction for long.
export const MAX_KEYS_PER_WRITE = 1000;
export const MAX_KEY_LENGTH = 256;
export const MAX_VALUE_BYTES = 64 * 1024;

// checkSealedMap says what is wrong with client-sealed boxes about to be stored, or returns null. Names
// follow the same rules as ever; boxes must be valid base64 in value-box shape (nonce plus ciphertext
// plus tag, at most a full secret plus overhead). The server cannot check the name-and-environment
// binding inside — only the client that sealed them can, by reading back.
export function checkSealedMap(boxes: Record<string, string>): string | null {
  const keys = Object.keys(boxes);
  if (keys.length > MAX_KEYS_PER_WRITE) return `at most ${MAX_KEYS_PER_WRITE} secrets per write`;
  for (const key of keys) {
    if (!key || key.length > MAX_KEY_LENGTH) return `secret names must be 1 to ${MAX_KEY_LENGTH} characters`;
    if (/[=\0\r\n]/.test(key)) return `secret name ${JSON.stringify(key.slice(0, 40))} contains "=", a newline or a null byte`;
    const text = boxes[key].replace(/\s/g, "");
    const raw = Buffer.from(text, "base64");
    if (raw.toString("base64") !== text) return `the box for ${key} is not valid base64`;
    if (raw.length < 12 + 16) return `the box for ${key} is too short to hold a value`;
    if (raw.length > MAX_VALUE_BYTES + 12 + 16) return `the box for ${key} is over ${MAX_VALUE_BYTES / 1024} KiB`;
  }
  return null;
}

// checkSecretMap says what is wrong with a map of secrets about to be written, or returns null.
export function checkSecretMap(values: Record<string, string>): string | null {
  const keys = Object.keys(values);
  if (keys.length > MAX_KEYS_PER_WRITE) return `at most ${MAX_KEYS_PER_WRITE} secrets per write`;
  for (const key of keys) {
    if (!key || key.length > MAX_KEY_LENGTH) return `secret names must be 1 to ${MAX_KEY_LENGTH} characters`;
    if (/[=\0\r\n]/.test(key)) return `secret name ${JSON.stringify(key.slice(0, 40))} contains "=", a newline or a null byte`;
    if (new TextEncoder().encode(values[key]).length > MAX_VALUE_BYTES) return `the value of ${key} is over ${MAX_VALUE_BYTES / 1024} KiB`;
  }
  return null;
}

// putMany sets several secrets in one transaction, moving the revision forward once.
// An empty who.userId means a service token, which was checked by the route.
export async function putMany(deps: Deps, who: Who, envId: string, values: Record<string, string>): Promise<void> {
  const { db } = deps;
  const userId = who.userId;
  if (userId) await allow(db, userId, envId, "write");
  await withCipher(deps, who, envScope(envId), true, (cipher) => db.transaction(async (tx) => {
    checkMark(cipher, await tx.one(
      `UPDATE environments SET revision = revision + 1 WHERE id = $1 RETURNING encryption, key_version`, [envId],
    ));
    if (userId) await allow(tx, userId, envId, "write");
    for (const key of Object.keys(values).sort()) {
      await writeVersion(tx, cipher, userId, envId, key, values[key]);
    }
  }));
}

// putAll writes many secrets at once, only if the revision is still `expected`. Otherwise Conflict.
export async function putAll(
  deps: Deps, who: Who, envId: string, values: Record<string, string>, expected: number, rotateKeys: string[] = [],
): Promise<number> {
  const { db } = deps;
  const userId = who.userId;
  if (userId) await allow(db, userId, envId, "write");
  return withCipher(deps, who, envScope(envId), true, (cipher) => db.transaction(async (tx) => {
    const row = await tx.one(
      `UPDATE environments SET revision = revision + 1 WHERE id = $1 AND revision = $2 RETURNING revision, encryption, key_version`,
      [envId, expected],
    );
    if (!row) throw new Conflict("stale secret revision");
    checkMark(cipher, row);
    if (userId) await allow(tx, userId, envId, "write");
    for (const key of Object.keys(values).sort()) {
      await writeVersion(tx, cipher, userId, envId, key, values[key]);
    }
    for (const key of new Set(rotateKeys)) {
      if (!Object.hasOwn(values, key) || !canRotate(key, values[key])) throw new Invalid("Select a rotatable secret");
      await tx.exec(`UPDATE secrets SET rotate_enabled=true, rotate_started_at=now(), rotated_at=NULL,
        rotate_interval_days=30 WHERE environment_id=$1 AND key_name=$2 AND NOT rotate_enabled`, [envId, key]);
    }
    return Number(row.revision);
  }));
}

// putClientSnapshot stores client-sealed boxes as an environment's next versions, moving the revision
// forward once. It authenticates nothing about the contents: the boxes arrive already sealed, and the
// client proves them by reading back. Names, sizes, shape and the revision race are checked here.
export async function putClientSnapshot(
  deps: Deps, who: Who, envId: string, boxes: Record<string, string>, expected: number,
): Promise<number> {
  const { db } = deps;
  const userId = who.userId;
  if (userId) await allow(db, userId, envId, "write");
  return db.transaction(async (tx) => {
    const row = await tx.one(
      `UPDATE environments SET revision = revision + 1 WHERE id = $1 AND revision = $2
       RETURNING revision, encryption, key_version`,
      [envId, expected],
    );
    if (!row) throw new Conflict("remote secrets changed; run envi diff or envi pull");
    if (row.encryption !== "dek") throw new DekRequired("this environment hasn't moved to data keys yet");
    if (userId) await allow(tx, userId, envId, "write");
    for (const key of Object.keys(boxes).sort()) {
      await writeSealedVersion(tx, who.userId, envId, key, Buffer.from(boxes[key].replace(/\s/g, ""), "base64"));
    }
    return Number(row.revision);
  });
}

// writeSealedVersion stores one client-sealed box as a secret's next version, with the same rows and
// audit events as a server-sealed write. The box is bytes the client made; nothing here opens it.
async function writeSealedVersion(tx: Queryable, userId: string, envId: string, key: string, sealed: Buffer) {
  const secret = await tx.one(
    `INSERT INTO secrets (environment_id, key_name) VALUES ($1, $2)
         ON CONFLICT (environment_id, key_name) DO UPDATE SET deleted_at = NULL,
         rotate_enabled = secrets.rotate_enabled AND secrets.deleted_at IS NULL
     RETURNING id`,
    [envId, key],
  );
  const version = await tx.one(
    `INSERT INTO secret_versions (secret_id, ciphertext, nonce, version_number, created_by)
     VALUES ($1, $2, $3, (SELECT COALESCE(MAX(version_number), 0) + 1 FROM secret_versions WHERE secret_id = $1), $4)
     RETURNING id`,
    [secret!.id, sealed, Buffer.alloc(0), userId || null],
  );
  await tx.exec(`UPDATE secrets SET current_version_id = $2 WHERE id = $1`, [secret!.id, version!.id]);
  await tx.exec(
    `INSERT INTO audit_events (org_id, actor_id, action, target_type, target_id, metadata)
     SELECT p.org_id, $1, 'secret.write', 'secret', $2, jsonb_build_object('local', true)
       FROM environments e JOIN projects p ON p.id = e.project_id
      WHERE e.id = $3`,
    [userId || null, secret!.id, envId],
  );
}

// deleteAbsentSecrets soft-deletes every active secret not in `keep`, with a secret.delete audit
// per secret. The caller has already bumped the revision once for the whole snapshot.
async function deleteAbsentSecrets(tx: Queryable, userId: string, envId: string, keep: string[]) {
  const absent = await tx.query(
    `SELECT id, key_name FROM secrets WHERE environment_id = $1 AND deleted_at IS NULL AND NOT (key_name = ANY($2::text[])) ORDER BY key_name`,
    [envId, keep],
  );
  for (const row of absent) {
    await tx.exec(`UPDATE secrets SET deleted_at = now() WHERE id = $1`, [row.id]);
    await deleteProxyPolicies(tx, envId, row.key_name);
    await tx.exec(
      `INSERT INTO audit_events (org_id, actor_id, action, target_type, target_id)
       SELECT p.org_id, $1, 'secret.delete', 'secret', $2
         FROM environments e JOIN projects p ON p.id = e.project_id
        WHERE e.id = $3`,
      [userId || null, row.id, envId],
    );
  }
}

// deleteProxyPolicies drops a deleted secret's sealed proxy copies and open
// approval cards, so neither can be spent after the secret is gone.
async function deleteProxyPolicies(tx: Queryable, envId: string, key: string) {
  // Instances that have not run the proxy migration have no policies to drop.
  const table = await tx.one("SELECT to_regclass('agent_proxy_policies') AS name");
  if (!table?.name) return;
  await tx.exec(
    "DELETE FROM agent_proxy_policies WHERE environment_id = $1 AND secret_name = $2", [envId, key]);
  await tx.exec(
    `UPDATE agent_proxy_requests SET status = 'expired', sealed_value = NULL
      WHERE environment_id = $1 AND secret_name = $2 AND status IN ('pending', 'approved_once')`,
    [envId, key]);
}

// remove marks one secret deleted and moves the revision forward. Its versions are kept.
// An empty userId means a service token, which was checked by the route.
export async function remove(db: Db, userId: string, envId: string, key: string): Promise<void> {
  if (userId) await allow(db, userId, envId, "write");
  await db.transaction(async (tx) => {
    // Lock the environment row first, as putMany/putAll/rotateSecret do, so a concurrent put and
    // delete on the same secret cannot deadlock. A NotFound below rolls the revision bump back.
    await tx.exec(`UPDATE environments SET revision = revision + 1 WHERE id = $1`, [envId]);
    if (userId) await allow(tx, userId, envId, "write");
    const secret = await tx.one(
      `UPDATE secrets SET deleted_at = now()
        WHERE environment_id = $1 AND key_name = $2 AND deleted_at IS NULL
       RETURNING id`,
      [envId, key],
    );
    if (!secret) throw new NotFound("secret not found");
    await deleteProxyPolicies(tx, envId, key);
    await tx.exec(
      `INSERT INTO audit_events (org_id, actor_id, action, target_type, target_id)
       SELECT p.org_id, $1, 'secret.delete', 'secret', $2
         FROM environments e JOIN projects p ON p.id = e.project_id
        WHERE e.id = $3`,
      [userId || null, secret.id, envId],
    );
  });
}

// writeVersion encrypts a value, stores it as the secret's next version, and records an audit event.
export async function writeVersion(tx: Queryable, cipher: Cipher, userId: string, envId: string, key: string, value: string) {
  const sealed = await cipher.seal(value, secretBound(envId, key));
  const secret = await tx.one(
    `INSERT INTO secrets (environment_id, key_name) VALUES ($1, $2)
         ON CONFLICT (environment_id, key_name) DO UPDATE SET deleted_at = NULL,
         rotate_enabled = secrets.rotate_enabled AND secrets.deleted_at IS NULL AND $3
     RETURNING id`,
    [envId, key, canRotate(key, value)],
  );
  const version = await tx.one(
    `INSERT INTO secret_versions (secret_id, ciphertext, nonce, version_number, created_by)
     VALUES ($1, $2, $3, (SELECT COALESCE(MAX(version_number), 0) + 1 FROM secret_versions WHERE secret_id = $1), $4)
     RETURNING id`,
    [secret!.id, sealed, Buffer.alloc(0), userId || null],
  );
  await tx.exec(`UPDATE secrets SET current_version_id = $1 WHERE id = $2`, [version!.id, secret!.id]);
  await tx.exec(
    `INSERT INTO audit_events (org_id, actor_id, action, target_type, target_id)
     SELECT p.org_id, $1, 'secret.write', 'secret', $2
       FROM environments e JOIN projects p ON p.id = e.project_id
      WHERE e.id = $3`,
    [userId || null, secret!.id, envId],
  );
}

// --- value rotation ------------------------------------------------------------

// RotationPolicy is a secret's own rotation schedule: off unless turned on, in days, last run.
export type RotationPolicy = { enabled: boolean; intervalDays: number; rotatedAt: string | null };

// The dashboard needs every visible schedule, without opening any secret values.
export async function listRotations(db: Db, userId: string, envId: string) {
  await allow(db, userId, envId, "read");
  return db.query(
    `SELECT key_name AS name, rotate_enabled AS enabled, rotate_interval_days AS interval_days, rotated_at
       FROM secrets WHERE environment_id = $1 AND deleted_at IS NULL`, [envId],
  );
}

// rotationPolicy reads a secret's rotation schedule. Readers may see it; only writers change it.
export async function rotationPolicy(db: Db, userId: string, envId: string, key: string): Promise<RotationPolicy> {
  if (userId) await allow(db, userId, envId, "read");
  const row = await db.one(
    `SELECT rotate_enabled, rotate_interval_days, rotated_at FROM secrets
      WHERE environment_id = $1 AND key_name = $2 AND deleted_at IS NULL`,
    [envId, key],
  );
  if (!row) throw new NotFound("secret not found");
  return {
    enabled: Boolean(row.rotate_enabled),
    intervalDays: Number(row.rotate_interval_days),
    rotatedAt: row.rotated_at ? new Date(row.rotated_at as string | Date).toISOString() : null,
  };
}

// setRotationPolicy turns a secret's rotation on or off. A null enabled or intervalDays keeps the
// stored value, so disabling ({enabled:false} with no interval) or omitting either field leaves the
// other untouched. The 1-3650 range is checked when a new interval is supplied, and whenever the
// resulting policy is enabled (so enabling with a stored 0 is refused, but disabling never is).
export async function setRotationPolicy(
  deps: Deps, who: Who, envId: string, key: string, enabled: boolean | null, intervalDays: number | null,
): Promise<RotationPolicy> {
  if (intervalDays !== null && (!Number.isInteger(intervalDays) || intervalDays < 1 || intervalDays > 3650)) {
    throw new Invalid("rotation interval must be 1 to 3650 days");
  }
  const { db } = deps, { userId } = who;
  if (userId) await allow(db, userId, envId, "write");
  const update = (cipher?: ScopeCipher) => db.transaction(async (tx) => {
    if (userId) await allow(tx, userId, envId, "write");
    const cur = await tx.one(
      `SELECT id, current_version_id, rotate_enabled, rotate_interval_days FROM secrets
        WHERE environment_id = $1 AND key_name = $2 AND deleted_at IS NULL FOR UPDATE`,
      [envId, key],
    );
    if (!cur) throw new NotFound("secret not found");
    // Enabling without an explicit interval is refused: the caller must name the new cadence.
    if (enabled === true && intervalDays === null) throw new Invalid("rotation interval must be 1 to 3650 days");
    const nextEnabled = enabled ?? Boolean(cur.rotate_enabled);
    if (nextEnabled) {
      const v = await tx.one("SELECT ciphertext FROM secret_versions WHERE id=$1", [cur.current_version_id]);
      if (!cipher || !v || !canRotate(key, await cipher.open(v.ciphertext, secretBound(envId,key)))) throw new Invalid("This variable cannot be rotated");
    }
    const nextInterval = intervalDays ?? Number(cur.rotate_interval_days);
    if (nextEnabled && (!Number.isInteger(nextInterval) || nextInterval < 1 || nextInterval > 3650)) {
      throw new Invalid("rotation interval must be 1 to 3650 days");
    }
    const row = await tx.one(
      `UPDATE secrets SET rotate_started_at = CASE WHEN $2 AND NOT rotate_enabled THEN now() ELSE rotate_started_at END,
       rotate_enabled = $2, rotate_interval_days = $3 WHERE id = $1
       RETURNING rotate_enabled, rotate_interval_days, rotated_at`,
      [cur.id, nextEnabled, nextInterval],
    );
    return {
      enabled: Boolean(row!.rotate_enabled),
      intervalDays: Number(row!.rotate_interval_days),
      rotatedAt: row!.rotated_at ? new Date(row!.rotated_at as string | Date).toISOString() : null,
    };
  });
  return enabled === false ? update() : withCipher(deps, who, envScope(envId), true, update);
}

export function replacementLength(previous: string) {
  return previous.length >= 16 && previous.length <= 256 ? previous.length : 32;
}

export function randomSecret(length: number) {
  return randomBytes(Math.ceil(length * 3 / 4)).toString("base64url").slice(0, length);
}

// rotateSecret replaces a value with a fresh random one through the normal write path, so it works
// on master and dek scopes alike. The rotation is audited as secret.rotate, not secret.write.
const dueCondition = "COALESCE(GREATEST(rotated_at, rotate_started_at), '-infinity') <= now() - (rotate_interval_days || ' days')::interval";
export async function rotateSecret(deps: Deps, who: Who, envId: string, key: string, scheduled = false): Promise<number> {
  const { db } = deps;
  if (who.userId) await allow(db, who.userId, envId, "write");
  return withCipher(deps, who, envScope(envId), true, (cipher) => db.transaction(async (tx) => {
    const row = await tx.one(
      `UPDATE environments SET revision = revision + 1 WHERE id = $1 RETURNING revision, encryption, key_version`, [envId],
    );
    if (!row) throw new NotFound("environment not found");
    checkMark(cipher, row);
    if (who.userId) await allow(tx, who.userId, envId, "write");
    const secret = await tx.one(
      `SELECT id, current_version_id FROM secrets WHERE environment_id = $1 AND key_name = $2 AND deleted_at IS NULL
       AND (NOT $3 OR (rotate_enabled AND ${dueCondition})) FOR UPDATE`, [envId, key, scheduled],
    );
    if (!secret) throw new NotFound("secret not found");
    const v = await tx.one("SELECT ciphertext FROM secret_versions WHERE id=$1", [secret.current_version_id]);
    const previous = await cipher.open(v!.ciphertext, secretBound(envId,key));
    if (!canRotate(key, previous)) throw new Invalid("This variable cannot be rotated");
    const sealed = await cipher.seal(randomSecret(replacementLength(previous)), secretBound(envId, key));
    const version = await tx.one(
      `INSERT INTO secret_versions (secret_id, ciphertext, nonce, version_number, created_by)
       VALUES ($1, $2, $3, (SELECT COALESCE(MAX(version_number), 0) + 1 FROM secret_versions WHERE secret_id = $1), $4)
       RETURNING id`,
      [secret.id, sealed, Buffer.alloc(0), who.userId || null],
    );
    await tx.exec(`UPDATE secrets SET current_version_id = $1, rotated_at = now() WHERE id = $2`, [version!.id, secret.id]);
    await tx.exec(
      `INSERT INTO audit_events (org_id, actor_id, action, target_type, target_id)
       SELECT p.org_id, $1, 'secret.rotate', 'secret', $2
         FROM environments e JOIN projects p ON p.id = e.project_id
        WHERE e.id = $3`,
      [who.userId || null, secret.id, envId],
    );
    return Number(row.revision);
  }));
}

// rotateDueSecrets rotates every secret past its interval. It runs from the cron trigger with no
// caller, so values open only while escrow lasts; anything else is skipped for the next pass.
export async function rotateDueSecrets(deps: Deps): Promise<{ rotated: number; skipped: number }> {
  const due = await deps.db.query(
    `SELECT environment_id, key_name FROM secrets
      WHERE rotate_enabled AND deleted_at IS NULL
        AND ${dueCondition}`,
  );
  const system: Who = { userId: "", userKey: null, tokenId: "", tokenKey: null };
  let rotated = 0, skipped = 0;
  for (const row of due) {
    try {
      await rotateSecret(deps, system, row.environment_id as string, row.key_name as string, true);
      rotated++;
    } catch {
      skipped++;
    }
  }
  return { rotated, skipped };
}

// readValues decrypts every current secret in an environment.
async function readValues(db: Queryable, cipher: Cipher, envId: string): Promise<Record<string, string>> {
  const rows = await db.query(
    `SELECT s.key_name, v.ciphertext
       FROM secrets s
       JOIN secret_versions v ON v.id = s.current_version_id
      WHERE s.environment_id = $1 AND s.deleted_at IS NULL`,
    [envId],
  );
  // Null-prototype map, same as above: "__proto__" is a legal secret name and must survive the trip.
  const values: Record<string, string> = Object.create(null);
  for (const row of rows) values[row.key_name] = await cipher.open(row.ciphertext, secretBound(envId, row.key_name));
  return values;
}
