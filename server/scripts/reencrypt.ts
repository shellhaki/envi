// Moves Envi from the one server key to data keys protected by people's passwords.
//
//   bun scripts/reencrypt.ts --dry-run            everything inside one transaction, then rolled back
//   bun scripts/reencrypt.ts --only <env id>      one environment (and its people and project), for a trial
//   bun scripts/reencrypt.ts                      everyone and everything, then the set-password emails
//   bun scripts/reencrypt.ts --verify             opens every moved value through escrow, writes nothing
//   bun scripts/reencrypt.ts --resend             a new link to everyone still on a default password
//   bun scripts/reencrypt.ts --file-keys          locks local projects' file keys with ENVI_FILE_KEY_SECRET
//                                                 (works with --dry-run)
//   bun scripts/reencrypt.ts --cutover            deletes the escrow copies: from then on only people's
//                                                 keys and service tokens open anything
//
// Needs DATABASE_URL and ENVI_ENCRYPTION_KEY (and RESEND_API_KEY, RESEND_FROM, ENVI_WEB_URL for the
// emails). It prints counts and ids, never a value, a key, a password or a link.
//
// --file-keys and --cutover also need ENVI_FILE_KEY_SECRET. Set it on the API first, with the same value:
// the API can't open a file key locked with a secret it doesn't have.
//
// Step 0 gives every person without a key pair a random default password, their key pair wrapped by it,
// and a set-password link. The link's page shows the password once: it is stored wrapped by a key from the
// link's token, which only the email holds, and cleared when the link is opened.
// Step 1 moves each environment's values (every version) and each project's key-value store to a new data
// key, sealed to every member and wrapped as escrow, checking each value before it commits.

import pg from "pg";
import { loadConfig } from "../src/config";
import { makeDb, useTypes, type Db, type Queryable } from "../src/db";
import type { Deps } from "../src/deps";
import { setPasswordEmail } from "../src/emails/password";
import type { Message } from "../src/mail";
import { memoryRedis } from "../src/redis";
import { createUserKeys, moveScope, phase, verifyScope, type Scope } from "../src/services/keys";
import { fileKeySecrets, openFileKey, sealFileKey } from "../src/services/projects";
import { createSetupToken, newDefaultPassword, setupLink, storePassword } from "../src/services/passwords";
import { endAllSessions } from "../src/services/sessions";
import { makeDeps } from "../src/setup";

export type Options = { dryRun?: boolean; only?: string; verify?: boolean; cutover?: boolean; resend?: boolean; fileKeys?: boolean; log?: (line: string) => void };

// Same derivation as the CLI and the web; kept exported for the tests.
export { derivePasswordKeys } from "../src/services/passwords";

export async function run(deps: Deps, options: Options = {}): Promise<{ ok: boolean; counts: Record<string, number> }> {
  const log = options.log ?? console.log;
  const { db } = deps;
  const counts: Record<string, number> = {};
  const add = (name: string, n = 1) => void (counts[name] = (counts[name] ?? 0) + n);

  if (options.verify) {
    for (const scope of await allScopes(db, "")) {
      const checked = await verifyScope(deps, db, scope);
      if (checked < 0) {
        add(`${scope.kind}s without escrow, not checked`);
        continue;
      }
      add(`${scope.kind} values checked`, checked);
      add(`${scope.kind}s checked`);
    }
    log(`verify: ${summary(counts)}: ok`);
    return { ok: true, counts };
  }

  if (options.fileKeys) return moveFileKeys(deps, !!options.dryRun, log);
  if (options.cutover) return cutover(deps, log);
  if (options.resend) return resend(deps, log);

  if (!deps.config.encryptionKey) throw new Error("ENVI_ENCRYPTION_KEY is required to move values");
  if ((await phase(db)) === "keys") throw new Error("the move is finished (phase 'keys'); nothing to do");

  // Dry run: one connection, one transaction, rolled back at the end. Otherwise a transaction per unit.
  const emails: Message[] = [];
  const work = async (q: Queryable | null) => {
    const unit = <T>(fn: (tx: Queryable) => Promise<T>): Promise<T> => (q ? fn(q) : db.transaction(fn));
    await (q ?? db).exec(`UPDATE encryption_state SET phase = 'escrow', changed_at = now() WHERE id = 1 AND phase = 'master'`);

    // Step 0: people.
    const people = await (q ?? db).query(
      `SELECT u.id, u.email FROM users u
        WHERE NOT EXISTS (SELECT 1 FROM user_keys k WHERE k.user_id = u.id)
          AND ($1::uuid IS NULL OR u.id IN (${readersOf}))
        ORDER BY u.created_at`,
      [options.only || null],
    );
    for (const person of people) {
      const { password, next } = await newDefaultPassword();
      const link = await unit(async (tx) => {
        await createUserKeys(tx, person.id, Buffer.from(next.kek, "base64url"));
        await storePassword(tx, person.id, next, true);
        await endAllSessions(tx, person.id);
        return setupLink(deps.config.webUrl, await createSetupToken(tx, person.id, password));
      });
      emails.push(setPasswordEmail(person.email, link, true));
      add("people given a default password");
    }
    log(`step 0: ${counts["people given a default password"] ?? 0} people given a default password and a key pair`);

    // Step 1: values.
    for (const scope of await allScopes(q ?? db, options.only ?? "")) {
      const moved = await unit((tx) => moveScope(deps, tx, scope));
      if (!moved) {
        add(`${scope.kind}s already moved`);
        continue;
      }
      add(`${scope.kind}s moved`);
      add(`${scope.kind} values moved`, moved.values);
      add("envelopes sealed to people", moved.envelopes);
      log(`${scope.kind} ${scope.id.slice(0, 8)}… ${moved.values} values, ${moved.envelopes} envelopes: ok`);
    }

    // Sessions that hold no key can't open anything after cutover; they end now, as announced.
    add("sessions ended", await (q ?? db).exec(
      `UPDATE sessions SET revoked_at = now() WHERE revoked_at IS NULL AND user_key_by_access IS NULL
          AND ($1::uuid IS NULL OR user_id IN (${readersOf}))`,
      [options.only || null],
    ));
  };

  if (options.dryRun) {
    await db.withClient(async (client) => {
      await client.exec("BEGIN");
      try {
        await work(client);
      } finally {
        await client.exec("ROLLBACK");
      }
    });
    log(`dry run (rolled back): ${summary(counts)}`);
    return { ok: true, counts };
  }

  await work(null);
  // Emails only after every environment moved, so nobody gets a link to a half-moved account.
  const failed = emails.length ? await deps.mailer.sendMany(emails) : 0;
  add("emails sent", emails.length - failed);
  if (failed) add("emails failed", failed);
  log(`done: ${summary(counts)}`);
  if (failed) log(`${failed} emails failed; those people can use "send a new link" on the sign-in page`);
  return { ok: true, counts };
}

// The people who can read an environment ($1), as in the access rules.
const readersOf = `
  SELECT g.subject_user_id FROM access_grants g JOIN environments e ON e.project_id = g.project_id
   WHERE e.id = $1 AND (g.environment_id = e.id OR (g.environment_id IS NULL AND NOT e.is_production))
  UNION
  SELECT m.user_id FROM environments e JOIN projects p ON p.id = e.project_id JOIN memberships m ON m.org_id = p.org_id
   WHERE e.id = $1 AND (NOT e.is_production OR m.role IN ('owner', 'admin'))`;

async function allScopes(db: Queryable, only: string): Promise<Scope[]> {
  const envs = await db.query(`SELECT id, project_id FROM environments WHERE ($1::uuid IS NULL OR id = $1) ORDER BY created_at`, [only || null]);
  const projects = only
    ? envs.map((e) => e.project_id as string)
    : (await db.query(`SELECT id FROM projects ORDER BY created_at`)).map((p) => p.id as string);
  return [
    ...envs.map((e) => ({ kind: "environment" as const, id: e.id as string })),
    ...projects.map((id) => ({ kind: "project" as const, id })),
  ];
}

// resend emails a new link to everyone still on a default password (their first email was lost). The link
// carries no password: opening it makes a new one and a new key pair. Before cutover that loses nothing,
// because escrow gives the new key pair its access back.
async function resend(deps: Deps, log: (line: string) => void) {
  if ((await phase(deps.db)) === "keys") throw new Error("after cutover a new key pair would lose access; people use \"email me one\" instead");
  const people = await deps.db.query(`SELECT id, email FROM users WHERE password_is_default ORDER BY created_at`);
  const emails: Message[] = [];
  for (const person of people) {
    const token = await createSetupToken(deps.db, person.id);
    emails.push(setPasswordEmail(person.email, setupLink(deps.config.webUrl, token), true));
  }
  const failed = emails.length ? await deps.mailer.sendMany(emails) : 0;
  const counts: Record<string, number> = { "people on a default password": people.length, "emails sent": emails.length - failed };
  if (failed) counts["emails failed"] = failed;
  log(`resend: ${summary(counts)}`);
  return { ok: !failed || failed < emails.length, counts };
}

const fileKeyRows = (db: Db) =>
  db.query<{ id: string; file_key_sealed: Buffer }>(`SELECT id, file_key_sealed FROM projects WHERE file_key_sealed IS NOT NULL ORDER BY created_at`);

const opensWith = (secrets: string[], sealed: Buffer) => openFileKey(secrets, sealed).catch(() => null);

// moveFileKeys locks every file key with ENVI_FILE_KEY_SECRET, so the older secrets can be deleted. The
// file key itself stays the same: encrypted .env files in people's repositories keep opening.
async function moveFileKeys(deps: Deps, dryRun: boolean, log: (line: string) => void) {
  const { config, db } = deps;
  if (!config.fileKeySecret) throw new Error("ENVI_FILE_KEY_SECRET is required to move file keys");
  const counts = { "file keys moved": 0, "file keys already moved": 0, "file keys that don't open": 0 };
  for (const row of await fileKeyRows(db)) {
    if (await opensWith([config.fileKeySecret], row.file_key_sealed)) {
      counts["file keys already moved"]++;
      continue;
    }
    const key = await opensWith(fileKeySecrets(config), row.file_key_sealed);
    if (!key) {
      counts["file keys that don't open"]++;
      log(`project ${row.id}: no secret set here opens its file key; left as it was`);
      continue;
    }
    const sealed = await sealFileKey(config.fileKeySecret, key);
    const check = await openFileKey([config.fileKeySecret], sealed);
    if (!key.every((byte, i) => byte === check[i])) throw new Error(`project ${row.id}: the new copy doesn't match; stopped`);
    if (!dryRun) await db.exec(`UPDATE projects SET file_key_sealed = $2 WHERE id = $1 AND file_key_sealed = $3`, [row.id, sealed, row.file_key_sealed]);
    counts["file keys moved"]++;
  }
  log(`${dryRun ? "dry run (nothing written): " : ""}${summary(counts)}`);
  return { ok: !counts["file keys that don't open"], counts };
}

async function cutover(deps: Deps, log: (line: string) => void) {
  const { db } = deps;
  // The next steps delete the secrets that lock older file keys, so none may still depend on them.
  if (!deps.config.fileKeySecret) throw new Error("ENVI_FILE_KEY_SECRET is required; set it on the API too, then run --file-keys");
  let oldFileKeys = 0;
  for (const row of await fileKeyRows(db)) if (!(await opensWith([deps.config.fileKeySecret], row.file_key_sealed))) oldFileKeys++;
  if (oldFileKeys) throw new Error(`${oldFileKeys} file keys aren't locked with ENVI_FILE_KEY_SECRET; run --file-keys first`);
  const left = await db.one(
    `SELECT (SELECT count(*) FROM environments e WHERE e.encryption = 'master' AND EXISTS (SELECT 1 FROM secrets s WHERE s.environment_id = e.id))
          + (SELECT count(*) FROM projects p WHERE p.kv_encryption = 'master' AND EXISTS (SELECT 1 FROM kv_entries k WHERE k.project_id = p.id)) AS n`,
  );
  if (Number(left!.n) > 0) throw new Error(`${left!.n} environments or key-value stores still use the server key; run the move first`);
  // Replacing data keys (post-quantum.ts) leaves escrow as the only way in until someone comes back.
  const onlyEscrow = await db.one(
    `SELECT (SELECT count(*) FROM environments e WHERE e.encryption = 'dek' AND EXISTS (SELECT 1 FROM secrets s WHERE s.environment_id = e.id)
               AND NOT EXISTS (SELECT 1 FROM key_envelopes k WHERE k.environment_id = e.id AND k.key_version = e.key_version AND k.user_id IS NOT NULL))
          + (SELECT count(*) FROM projects p WHERE p.kv_encryption = 'dek' AND EXISTS (SELECT 1 FROM kv_entries v WHERE v.project_id = p.id)
               AND NOT EXISTS (SELECT 1 FROM key_envelopes k WHERE k.project_id = p.id AND k.key_version = p.kv_key_version AND k.user_id IS NOT NULL)) AS n`,
  );
  if (Number(onlyEscrow!.n) > 0) throw new Error(`${onlyEscrow!.n} environments or key-value stores can only be opened through escrow; cutover would lose their values`);
  const unsealed = await db.query(
    `SELECT t.id FROM api_tokens t JOIN service_identities si ON si.id = t.service_identity_id
      WHERE t.revoked_at IS NULL AND (t.expires_at IS NULL OR t.expires_at > now())
        AND NOT EXISTS (SELECT 1 FROM key_envelopes k WHERE k.api_token_id = t.id)`,
  );
  const counts = await db.transaction(async (tx) => {
    const escrow = await tx.exec(`DELETE FROM key_envelopes WHERE user_id IS NULL AND api_token_id IS NULL`);
    await tx.exec(`UPDATE encryption_state SET phase = 'keys', changed_at = now() WHERE id = 1`);
    const sessions = await tx.exec(`UPDATE sessions SET revoked_at = now() WHERE revoked_at IS NULL AND user_key_by_access IS NULL`);
    return { "escrow envelopes deleted": escrow, "sessions ended": sessions, "service tokens that never got a key": unsealed.length };
  });
  log(`cutover: ${summary(counts)}`);
  for (const t of unsealed) log(`service token ${t.id} was never used since the move and can't open its environment; replace it`);
  log("next: check that the API has the same ENVI_FILE_KEY_SECRET, set ENVI_PRELOGIN_SECRET and ENVI_MASTER_KEY=retired on it, then delete ENVI_ENCRYPTION_KEY everywhere");
  return { ok: true, counts };
}

const summary = (counts: Record<string, number>) =>
  Object.entries(counts).map(([name, n]) => `${n} ${name}`).join(", ") || "nothing to do";

function parseArgs(argv: string[]): Options {
  const options: Options = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--verify") options.verify = true;
    else if (arg === "--cutover") options.cutover = true;
    else if (arg === "--resend") options.resend = true;
    else if (arg === "--file-keys") options.fileKeys = true;
    else if (arg === "--only") options.only = argv[++i] ?? "";
    else throw new Error(`unknown argument ${arg}`);
  }
  if (options.only !== undefined && !/^[0-9a-f-]{36}$/i.test(options.only)) throw new Error("--only needs an environment id");
  return options;
}

if (import.meta.main) {
  const options = parseArgs(process.argv.slice(2));
  const config = loadConfig(process.env);
  if (!config.databaseUrl) throw new Error("DATABASE_URL is required");
  useTypes(pg.types);
  const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 2 });
  const db: Db = makeDb(pool);
  console.log(`database host: ${new URL(config.databaseUrl).hostname}`);
  const deps = await makeDeps(config, db, memoryRedis(), (w) => void w.catch(() => {}));
  try {
    if (!(await run(deps, options)).ok) process.exitCode = 1;
  } catch (err) {
    console.error(`stopped: ${(err as Error).message}`);
    process.exitCode = 1;
  } finally {
    await db.end();
  }
}
