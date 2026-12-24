// Moves Envi's stored keys to post-quantum encryption (X-Wing: X25519 and ML-KEM-768 together).
//
//   bun scripts/post-quantum.ts --status                      counts what is done and what is left, writes nothing
//   bun scripts/post-quantum.ts --dry-run                     does and checks everything, then rolls it back
//   bun scripts/post-quantum.ts --start --host <db host>      from now on, new and returning people get X-Wing keys
//   bun scripts/post-quantum.ts --host <db host>              replaces the data keys and encrypts every value again
//   bun scripts/post-quantum.ts --only <env id> --host <...>  one environment, for a trial
//   bun scripts/post-quantum.ts --verify                      opens every value through escrow, writes nothing
//
// Needs DATABASE_URL and ENVI_ENCRYPTION_KEY, and the VERCEL_* settings with ENVI_VERCEL_SYNC_KEY when an
// environment syncs to Vercel. Anything that writes also needs --host, the host in DATABASE_URL, typed out:
// it is there so a command meant for a copy can't reach production. It prints counts and ids, never a value or a key.
//
// Order: run migrations/052_post_quantum.sql, deploy the API everywhere, --start, then the run. After --start
// an older API can't read the new keys, so don't roll the API back past this release.
//
// The run can be repeated and stopped at any point: each environment is one transaction, production first, and
// finished ones are skipped. Run it again later for agents that still had an X25519 key. It has to happen
// before `reencrypt.ts --cutover`, because it opens the current data keys through escrow.

import pg from "pg";
import { loadConfig } from "../src/config";
import { makeDb, useTypes, type Queryable } from "../src/db";
import type { Deps } from "../src/deps";
import { memoryRedis } from "../src/redis";
import { phase, postQuantumOn, verifyScope, type Scope } from "../src/services/keys";
import { replaceDataKey, type Replaced } from "../src/services/postQuantum";
import { makeDeps } from "../src/setup";

export type Options = { status?: boolean; dryRun?: boolean; start?: boolean; verify?: boolean; only?: string; host?: string; log?: (line: string) => void };
type Result = { ok: boolean; counts: Record<string, number> };

class RolledBack extends Error {}

export async function run(deps: Deps, options: Options = {}): Promise<Result> {
  const log = options.log ?? console.log;
  if (options.status) return status(deps, log);
  if (options.verify) return verify(deps, log, options.only ?? "");
  if (options.start) {
    await deps.db.exec(`UPDATE encryption_state SET post_quantum = true WHERE id = 1`);
    log("started: new key pairs use X-Wing, and people get theirs the next time they use Envi");
    return { ok: true, counts: {} };
  }

  if (!deps.config.encryptionKey) throw new Error("ENVI_ENCRYPTION_KEY is required to open the current data keys");
  if ((await phase(deps.db)) !== "escrow") throw new Error("this needs the escrow copies: after scripts/reencrypt.ts, and before its --cutover");
  if (!options.dryRun && !(await postQuantumOn(deps.db))) throw new Error("run --start first, once every API server runs this release");

  const { counts, add } = counter();
  let failed = 0;
  for (const scope of await allScopes(deps.db, options.only ?? "")) {
    try {
      const done = await replaceOne(deps, scope, Boolean(options.dryRun));
      if (!done) {
        add(`${scope.kind}s with nothing to do`);
        continue;
      }
      add(`${scope.kind}s given a new data key`);
      add("values encrypted again", done.values);
      add("envelopes sealed to people", done.people);
      add("agents given the new key", done.agents);
      add("agents still on X25519", done.waitingAgents);
      log(`${scope.kind} ${scope.id.slice(0, 8)}… ${done.values} values: ok`);
    } catch (err) {
      failed++;
      log(`${scope.kind} ${scope.id}: ${(err as Error).message}`);
    }
  }
  // Values sealed to a running CLI's X25519 key. That CLI asks for approval again.
  if (!options.dryRun && !options.only) {
    add("agent session values cleared", await deps.db.exec(
      `UPDATE agent_placeholders SET sealed_value = NULL, version_id = NULL WHERE length(recipient) = 32 AND sealed_value IS NOT NULL`,
    ));
  }
  log(`${options.dryRun ? "dry run (rolled back)" : "done"}: ${summary(counts)}`);
  if (failed) log(`${failed} failed and were left exactly as they were`);
  return { ok: failed === 0, counts };
}

async function replaceOne(deps: Deps, scope: Scope, dryRun: boolean): Promise<Replaced | null> {
  let done: Replaced | null = null;
  try {
    await deps.db.transaction(async (tx) => {
      if (dryRun) await tx.exec(`UPDATE encryption_state SET post_quantum = true WHERE id = 1`);
      done = await replaceDataKey(deps, tx, scope);
      if (dryRun) throw new RolledBack();
    });
  } catch (err) {
    if (!(err instanceof RolledBack)) throw err;
  }
  return done;
}

async function verify(deps: Deps, log: (line: string) => void, only: string): Promise<Result> {
  const { counts, add } = counter();
  for (const scope of await allScopes(deps.db, only)) {
    const checked = await verifyScope(deps, deps.db, scope).catch((err: Error) => {
      throw new Error(`${scope.kind} ${scope.id}: a value doesn't open: ${err.message}`);
    });
    if (checked < 0) add(`${scope.kind}s without escrow, not checked`);
    else add("values opened", checked);
  }
  log(`verify: ${summary(counts)}: ok`);
  return { ok: true, counts };
}

// An X25519 box doesn't start with the X-Wing header.
const isOld = (box: string) => `${box} IS NOT NULL AND substring(${box} FROM 1 FOR 8) <> 'envi-xw1'::bytea`;

async function status(deps: Deps, log: (line: string) => void): Promise<Result> {
  const row = await deps.db.one(`SELECT
    (SELECT post_quantum FROM encryption_state WHERE id = 1) AS started,
    (SELECT count(*) FROM user_keys WHERE length(public_key) <> 32) AS "people on X-Wing",
    (SELECT count(*) FROM user_keys WHERE length(public_key) = 32) AS "people still on X25519",
    (SELECT count(*) FROM agents WHERE length(public_key) <> 32 AND state <> 'revoked') AS "agents on X-Wing",
    (SELECT count(*) FROM agents WHERE length(public_key) = 32 AND state <> 'revoked') AS "agents still on X25519",
    (SELECT count(*) FROM environments WHERE encryption = 'dek' AND pq_key_version = key_version) AS "environments done",
    (SELECT count(*) FROM environments WHERE encryption = 'dek' AND pq_key_version <> key_version) AS "environments left",
    (SELECT count(*) FROM environments e WHERE encryption = 'master' AND EXISTS (SELECT 1 FROM secrets s WHERE s.environment_id = e.id)) AS "environments still on the server key",
    (SELECT count(*) FROM projects WHERE kv_encryption = 'dek' AND kv_pq_key_version = kv_key_version) AS "key-value stores done",
    (SELECT count(*) FROM projects WHERE kv_encryption = 'dek' AND kv_pq_key_version <> kv_key_version) AS "key-value stores left",
    (SELECT count(*) FROM key_envelopes WHERE user_id IS NOT NULL AND ${isOld("sealed")}) AS "X25519 envelopes for people",
    (SELECT count(*) FROM agent_grants g JOIN environments e ON e.id = g.environment_id WHERE e.encryption = 'dek' AND ${isOld("envelope")}) AS "X25519 envelopes for agents",
    (SELECT count(*) FROM agent_placeholders WHERE ${isOld("sealed_value")}) AS "X25519 values for agent sessions",
    (SELECT count(*) FROM users WHERE ${isOld("totp_sealed")}) AS "X25519 two-step secrets"`);
  const { started, ...rest } = row!;
  const counts = Object.fromEntries(Object.entries(rest).map(([name, n]) => [name, Number(n)]));
  log(`started: ${started ? "yes" : "no"}`);
  for (const [name, n] of Object.entries(counts)) log(`${String(n).padStart(7)}  ${name}`);
  return { ok: true, counts };
}

// Production environments first: they hold the most sensitive values.
async function allScopes(db: Queryable, only: string): Promise<Scope[]> {
  const envs = await db.query(`SELECT id FROM environments WHERE ($1::uuid IS NULL OR id = $1) ORDER BY is_production DESC, created_at`, [only || null]);
  const projects = only ? [] : await db.query(`SELECT id FROM projects ORDER BY created_at`);
  return [
    ...envs.map((e) => ({ kind: "environment" as const, id: e.id as string })),
    ...projects.map((p) => ({ kind: "project" as const, id: p.id as string })),
  ];
}

function counter() {
  const counts: Record<string, number> = {};
  return { counts, add: (name: string, n = 1) => void (counts[name] = (counts[name] ?? 0) + n) };
}

const summary = (counts: Record<string, number>) =>
  Object.entries(counts).filter(([, n]) => n).map(([name, n]) => `${n} ${name}`).join(", ") || "nothing to do";

export function parseArgs(argv: string[], databaseHost: string): Options {
  const options: Options = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--status") options.status = true;
    else if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--start") options.start = true;
    else if (arg === "--verify") options.verify = true;
    else if (arg === "--only") options.only = argv[++i] ?? "";
    else if (arg === "--host") options.host = argv[++i] ?? "";
    else throw new Error(`unknown argument ${arg}`);
  }
  if (options.only !== undefined && !/^[0-9a-f-]{36}$/i.test(options.only)) throw new Error("--only needs an environment id");
  const writes = !options.status && !options.verify && !options.dryRun;
  if (writes && options.host !== databaseHost) {
    throw new Error(`this writes to the database at ${databaseHost}. If that is the one you mean, add --host ${databaseHost}`);
  }
  return options;
}

if (import.meta.main) {
  const config = loadConfig(process.env);
  if (!config.databaseUrl) throw new Error("DATABASE_URL is required");
  const host = new URL(config.databaseUrl).hostname;
  console.log(`database host: ${host}`);
  useTypes(pg.types);
  const db = makeDb(new pg.Pool({ connectionString: config.databaseUrl, max: 2 }));
  try {
    const options = parseArgs(process.argv.slice(2), host);
    const deps = await makeDeps(config, db, memoryRedis(), (w) => void w.catch(() => {}));
    if (!(await run(deps, options)).ok) process.exitCode = 1;
  } catch (err) {
    console.error(`stopped: ${(err as Error).message}`);
    process.exitCode = 1;
  } finally {
    await db.end();
  }
}
