// Replace data keys that X25519 boxes once held, so a quantum computer can't open the values. Used by
// scripts/post-quantum.ts.
//
// A data key sealed with X25519 may sit in an old copy of the database, waiting for a quantum computer.
// Sealing the same key again with X-Wing would not help, so each environment and key-value store gets a new
// data key and every value is encrypted again. The escrow copy opens the old key and holds the new one, so
// this only works before cutover.

import { aesCipher, type Cipher } from "../crypto";
import type { Queryable } from "../db";
import type { Deps } from "../deps";
import { isPostQuantumKey, randomBytes, seal, unwrap } from "../envelope";
import {
  agentBound, classicBoxMade, column, envelopeBound, escrowBox, kvBound, masterBytes, putEnvelope, scopeState,
  secretBound, setPostQuantumVersion, shareDataKey, type Scope,
} from "./keys";
import { mappingBound, vercelCipher, vercelSettings } from "./vercel";

const BATCH = 200;

export type Replaced = { values: number; people: number; agents: number; waitingAgents: number };

// replaceDataKey does one scope inside the caller's transaction, and checks every value. null: nothing to do.
export async function replaceDataKey(deps: Deps, tx: Queryable, scope: Scope): Promise<Replaced | null> {
  // Taken first, as the Vercel sync does, so a sync never sees half of the change.
  const mappings = scope.kind === "environment"
    ? await tx.query(`SELECT id, sealed_key, key_version FROM vercel_environments WHERE environment_id = $1 AND encryption = 'dek' AND sealed_key IS NOT NULL FOR UPDATE`, [scope.id])
    : [];
  const state = await scopeState(tx, scope, true);
  if (state.encryption !== "dek" || state.pqVersion === state.version) return null;
  const version = state.version + 1;
  const old = await openEscrow(deps, tx, scope, state.version);
  const dek = randomBytes(32);
  const values = await reencrypt(tx, scope, await aesCipher(old, true), await aesCipher(dek, true));

  // Every older envelope goes. Service tokens and people without a post-quantum key get theirs through
  // escrow the next time they are used.
  await tx.exec(`DELETE FROM key_envelopes WHERE ${column(scope)} = $1`, [scope.id]);
  const revision = scope.kind === "environment" ? (await tx.one(`SELECT revision FROM environments WHERE id = $1`, [scope.id]))!.revision : null;
  await tx.exec(scope.kind === "environment"
    // A new revision makes a write prepared with the old key fail, instead of storing a value nothing opens.
    ? `UPDATE environments SET key_version = $2, revision = revision + 1 WHERE id = $1`
    : `UPDATE projects SET kv_key_version = $2 WHERE id = $1`, [scope.id, version]);
  await setPostQuantumVersion(tx, scope, version);
  await putEnvelope(tx, scope, version, { escrow: true }, await escrowBox(deps, scope, version, dek));
  const people = await shareDataKey(tx, scope, version, dek);
  const agents = await resealGrants(tx, scope, state.version, version, dek);

  for (const mapping of mappings) {
    if (Number(mapping.key_version) !== state.version) continue; // Already stale; the sync asks to be enabled again.
    const settings = vercelSettings(deps.config);
    if (!settings) throw new Error("this environment syncs to Vercel: set the VERCEL_* settings and ENVI_VERCEL_SYNC_KEY as on the API");
    const cipher = await vercelCipher(settings);
    await cipher.open(mapping.sealed_key, mappingBound(mapping.id, state.version)); // Proves this is the API's sync key.
    // The revision moved on without any value changing, so a mapping that was up to date still is.
    await tx.exec(`UPDATE vercel_environments SET sealed_key = $2, key_version = $3,
        applied_revision = applied_revision + (applied_revision = $4)::int WHERE id = $1`, [
      mapping.id, await cipher.seal(Buffer.from(dek).toString("base64"), mappingBound(mapping.id, version)), version, revision,
    ]);
  }
  return { values, people, ...agents };
}

async function openEscrow(deps: Deps, db: Queryable, scope: Scope, version: number): Promise<Uint8Array> {
  const row = await db.one(
    `SELECT sealed FROM key_envelopes WHERE ${column(scope)} = $1 AND key_version = $2 AND user_id IS NULL AND api_token_id IS NULL`,
    [scope.id, version],
  );
  if (!row) throw new Error(`${scope.kind} ${scope.id} has no escrow copy, so its data key can't be replaced here`);
  return unwrap(masterBytes(deps), row.sealed, envelopeBound(scope, version)).catch(() => {
    throw new Error(`${scope.kind} ${scope.id}: ENVI_ENCRYPTION_KEY doesn't open its escrow copy; is it the API's key?`);
  });
}

// reencrypt moves every value of a scope, old versions included, from one key to another.
async function reencrypt(tx: Queryable, scope: Scope, from: Cipher, to: Cipher): Promise<number> {
  const environment = scope.kind === "environment";
  const rows = await tx.query(environment
    ? `SELECT v.id, v.ciphertext, s.key_name FROM secret_versions v JOIN secrets s ON s.id = v.secret_id WHERE s.environment_id = $1`
    : `SELECT id, ciphertext, key_name FROM kv_entries WHERE project_id = $1`, [scope.id]);
  for (let start = 0; start < rows.length; start += BATCH) {
    const ids: string[] = [], boxes: Buffer[] = [];
    for (const row of rows.slice(start, start + BATCH)) {
      const bound = environment ? secretBound(scope.id, row.key_name) : kvBound(scope.id, row.key_name);
      const plain = await from.open(row.ciphertext, bound).catch(() => {
        throw new Error(`a value in ${scope.kind} ${scope.id} doesn't open with its current key (row ${row.id}); nothing there was changed`);
      });
      const box = await to.seal(plain, bound);
      if ((await to.open(box, bound)) !== plain) throw new Error(`check failed for a value in ${scope.id}`);
      ids.push(row.id);
      boxes.push(box);
    }
    const table = environment ? "secret_versions" : "kv_entries";
    const changed = await tx.exec(
      `UPDATE ${table} t SET ciphertext = n.box FROM unnest($1::uuid[], $2::bytea[]) AS n(id, box) WHERE t.id = n.id`, [ids, boxes],
    );
    if (changed !== ids.length) throw new Error(`${scope.id}: ${ids.length} values sealed but ${changed} stored`);
  }
  return rows.length;
}

// resealGrants gives agents the new data key. One still on an X25519 key gets an X25519 box, or it would
// stop working, and the scope stays marked so a later run replaces the key again.
async function resealGrants(tx: Queryable, scope: Scope, from: number, to: number, dek: Uint8Array) {
  if (scope.kind !== "environment") return { agents: 0, waitingAgents: 0 };
  const grants = await tx.query(
    `SELECT g.agent_id, a.public_key FROM agent_grants g JOIN agents a ON a.id = g.agent_id
      WHERE g.environment_id = $1 AND g.key_version = $2 AND g.envelope IS NOT NULL AND a.state <> 'revoked'
      GROUP BY g.agent_id, a.public_key`, [scope.id, from],
  );
  let waitingAgents = 0;
  for (const grant of grants) {
    if (!isPostQuantumKey(grant.public_key)) waitingAgents++;
    await tx.exec(`UPDATE agent_grants SET envelope = $4, key_version = $5 WHERE agent_id = $1 AND environment_id = $2 AND key_version = $3`, [
      grant.agent_id, scope.id, from, Buffer.from(await seal(grant.public_key, dek, agentBound(grant.agent_id, scope.id, to))), to,
    ]);
  }
  // What is left was sealed for revoked agents, or was already stale.
  await tx.exec(`UPDATE agent_grants SET envelope = NULL WHERE environment_id = $1 AND key_version <> $2`, [scope.id, to]);
  if (waitingAgents) await classicBoxMade(tx, scope);
  return { agents: grants.length, waitingAgents };
}
