// Projects and their environments, and who may see or change them.

import { isKeyName } from "./keyNames";
import type { Db } from "../db";
import { Forbidden, NotFound } from "../errors";

// Field names match what the dashboard and CLI already read.
export type Project = { ID: string; OrgID: string; Name: string; Description: string; Kind: string; HasFileKey: boolean; Environments: number };
export type Environment = { ID: string; ProjectID: string; Name: string; Production: boolean };

export const DEFAULT_ENVIRONMENT = "default";

const projectColumns = `p.id AS "ID", p.org_id AS "OrgID", p.name AS "Name", p.description AS "Description", p.kind AS "Kind", (p.file_key_sealed IS NOT NULL) AS "HasFileKey"`;
const envColumns = `e.id AS "ID", e.project_id AS "ProjectID", e.name AS "Name", e.is_production AS "Production"`;

export type ProjectKind = "cloud" | "local";

// createProject makes a normal project and its default environment together.
// Every project is the same kind; a sealed file-encryption key (see
// sealFileKey) is an optional feature for CLI-encrypted .env files, created
// at creation only for legacy kind:'local' callers or later on demand.
export async function createProject(
  db: Db, userId: string, orgId: string, name: string, description = "",
  opts: { kind?: ProjectKind; fileKeySealed?: Buffer | null } = {},
): Promise<Project> {
  if (!(await isOrgAdmin(db, userId, orgId))) throw new Forbidden();
  const kind = "cloud"; // unified: kind is legacy input, projects are all normal
  return db.transaction(async (tx) => {
    const project = await tx.one<Project>(
      `INSERT INTO projects AS p (org_id, name, description, kind, file_key_sealed) VALUES ($1, $2, $3, $4, $5) RETURNING ${projectColumns}`,
      [orgId, name, description, kind, opts.fileKeySealed ?? null],
    );
    await tx.exec(`INSERT INTO environments (project_id, name, is_production) VALUES ($1, $2, false)`, [project!.ID, DEFAULT_ENVIRONMENT]);
    return { ...project!, Environments: 1 };
  });
}

// --- Local-project file keys -------------------------------------------------
// A 'local' project's file key is generated at creation, sealed with
// AES-256-GCM under a storage key derived (SHA-256) from
// ENVI_FILE_KEY_SECRET, and bound to this purpose. The plaintext key is
// handed only to project viewers over the authenticated API, so the CLI can
// encrypt/decrypt .env files locally. Trust note, stated plainly: unlike
// Cloud secrets (client-sealed), a server operator with both the database
// and the deployment secret could recover a local project's file key —
// that is the accepted trade-off of "Envi stores the key, not the secrets".

import type { Config } from "../config";
import { aesCipher } from "../crypto";

const FILE_KEY_BOUND = "envi/file-key/v1";

// fileKeySecrets lists the secrets a file key may be locked with. New keys use the first. The others are
// from before ENVI_FILE_KEY_SECRET existed, and stay readable until `reencrypt.ts --file-keys` has run.
export function fileKeySecrets(config: Pick<Config, "fileKeySecret" | "preloginSecret" | "encryptionKey">): string[] {
  return [config.fileKeySecret, config.preloginSecret, config.encryptionKey].filter(Boolean);
}

async function fileKeyCipher(material: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("envi/file-key-storage/v1\0" + material));
  return aesCipher(new Uint8Array(digest), true);
}

// The cipher seals strings, so the raw key bytes travel as base64 text.
export async function sealFileKey(material: string, plain: Uint8Array): Promise<Buffer> {
  const cipher = await fileKeyCipher(material);
  return cipher.seal(Buffer.from(plain).toString("base64"), FILE_KEY_BOUND);
}

export async function openFileKey(secrets: string[], sealed: Uint8Array): Promise<Uint8Array> {
  for (const secret of secrets) {
    const cipher = await fileKeyCipher(secret);
    const text = await cipher.open(sealed, FILE_KEY_BOUND).catch(() => null);
    if (text !== null) return Buffer.from(text, "base64");
  }
  throw new Error("no configured secret opens this file key");
}

// projectFileKey returns the project's kind and sealed file key. Only someone
// who can view the project may read it; anything else is Forbidden.
export async function projectFileKey(
  db: Db, userId: string, projectId: string,
): Promise<{ kind: string; sealed: Buffer | null }> {
  if (!(await canView(db, userId, projectId))) throw new Forbidden();
  const row = await db.one<{ kind: string; file_key_sealed: Buffer | null }>(
    "SELECT kind, file_key_sealed FROM projects WHERE id = $1",
    [projectId],
  );
  return { kind: row?.kind ?? "cloud", sealed: row?.file_key_sealed ?? null };
}

// auditFileKey records key creation/use in the org audit log.
export async function auditFileKey(db: Db, userId: string, projectId: string, action: "file_key.create" | "file_key.read") {
  await db.exec(
    `INSERT INTO audit_events (org_id, actor_id, action, target_type, target_id)
     SELECT org_id, $2, $3, 'project', id FROM projects WHERE id = $1`,
    [projectId, userId, action],
  );
}

// setFileKey stores a sealed file key only if the project has none yet.
// Returns true when this call created it. Manage permission required.
export async function setFileKey(db: Db, userId: string, projectId: string, sealed: Buffer): Promise<boolean> {
  if (!(await canManage(db, userId, projectId, ""))) throw new Forbidden();
  const changed = await db.exec(
    "UPDATE projects SET file_key_sealed = $2 WHERE id = $1 AND file_key_sealed IS NULL",
    [projectId, sealed],
  );
  return changed > 0;
}

// listProjects returns the projects the user is a member of or has been invited to.
export async function listProjects(db: Db, userId: string): Promise<Project[]> {
  return db.query<Project>(
    `SELECT ${projectColumns}, COUNT(DISTINCT e.id) AS "Environments"
       FROM projects p
       LEFT JOIN environments e ON e.project_id = p.id
       LEFT JOIN memberships m ON m.org_id = p.org_id AND m.user_id = $1
       LEFT JOIN active_access_grants g ON g.project_id = p.id AND g.subject_user_id = $1
      WHERE m.id IS NOT NULL OR g.id IS NOT NULL
      GROUP BY p.id, p.org_id, p.name, p.description, p.kind
      ORDER BY "Name"`,
    [userId],
  );
}

// Count only cloud secrets visible under the same scope as listKeyNames, and how many of them are keys.
// EXISTS avoids counting a key twice when both membership and a grant apply.
export async function visibleCounts(db: Db, userId: string): Promise<{ secrets: number; keys: number }> {
  const rows = await db.query<{ name: string; total: number }>(
    `SELECT s.key_name AS name, count(*)::int AS total
       FROM projects p
       JOIN environments e ON e.project_id = p.id
       JOIN secrets s ON s.environment_id = e.id AND s.deleted_at IS NULL
      WHERE (
        EXISTS (SELECT 1 FROM memberships m WHERE m.org_id = p.org_id AND m.user_id = $1
          AND (NOT e.is_production OR m.role IN ('owner','admin')))
        OR EXISTS (SELECT 1 FROM active_access_grants g WHERE g.project_id = p.id AND g.subject_user_id = $1
          AND (g.environment_id = e.id OR (g.environment_id IS NULL AND NOT e.is_production)))
      )
      GROUP BY s.key_name`,
    [userId],
  );
  const sum = (list: typeof rows) => list.reduce((n, row) => n + row.total, 0);
  return { secrets: sum(rows), keys: sum(rows.filter((row) => isKeyName(row.name))) };
}

// updateProject renames a project / changes description. Owner/admin only, audit-logged.
export async function updateProject(db: Db, userId: string, projectId: string, name: string, description: string): Promise<Project> {
  return db.transaction(async (tx) => {
    const project = await tx.one<Project>(
      `UPDATE projects p SET name = $1, description = $2 FROM memberships m
        WHERE p.id = $3 AND m.org_id = p.org_id AND m.user_id = $4 AND m.role IN ('owner','admin')
       RETURNING ${projectColumns}, (SELECT COUNT(*)::int FROM environments e WHERE e.project_id = p.id) AS "Environments"`,
      [name, description, projectId, userId],
    );
    if (!project) throw new Forbidden();
    await tx.exec(`INSERT INTO audit_events (org_id, actor_id, action, target_type, target_id) VALUES ($1,$2,'project.update','project',$3)`, [project.OrgID, userId, projectId]);
    return project;
  });
}

// deleteProject removes the project and everything in it. Only an org owner or admin may.
export async function deleteProject(db: Db, userId: string, projectId: string): Promise<void> {
  const changed = await db.exec(
    `DELETE FROM projects p USING memberships m
      WHERE p.id = $1 AND m.org_id = p.org_id AND m.user_id = $2 AND m.role IN ('owner', 'admin')`,
    [projectId, userId],
  );
  if (changed === 0) throw new Forbidden();
}

export async function createEnvironment(db: Db, userId: string, projectId: string, name: string, production: boolean): Promise<Environment> {
  // Creating an environment is project-wide: an env-scoped manage grant is not enough.
  if (!(await canManage(db, userId, projectId, ""))) throw new Forbidden();
  const env = await db.one<Environment>(
    `INSERT INTO environments AS e (project_id, name, is_production) VALUES ($1, $2, $3) RETURNING ${envColumns}`,
    [projectId, name, production],
  );
  return env!;
}

// listEnvironments returns the environments the user can see in a project.
export async function listEnvironments(db: Db, userId: string, projectId: string): Promise<Environment[]> {
  if (!(await canView(db, userId, projectId))) throw new Forbidden();
  return db.query<Environment & { created_at: Date }>(
    `SELECT DISTINCT ${envColumns}, e.created_at
       FROM environments e
       JOIN projects p ON p.id = e.project_id
       LEFT JOIN memberships m ON m.org_id = p.org_id AND m.user_id = $2
       LEFT JOIN active_access_grants g ON g.project_id = p.id AND g.subject_user_id = $2
            AND (g.environment_id = e.id OR (g.environment_id IS NULL AND NOT e.is_production))
      WHERE p.id = $1 AND (g.id IS NOT NULL OR (m.id IS NOT NULL AND (NOT e.is_production OR m.role IN ('owner', 'admin'))))
      ORDER BY e.created_at, "Name"`,
    [projectId, userId],
  ).then((rows) => rows.map(({ created_at, ...env }) => env as Environment));
}

// listKeyNames gives the names of the secrets in each environment of a project the user can see, never the
// values: nothing is decrypted and nothing is read in the audit sense. The CLI uses it to warn about a name
// that one environment has and another lacks.
export async function listKeyNames(db: Db, userId: string, projectId: string): Promise<{ ID: string; Name: string; Keys: string[] }[]> {
  if (!(await canView(db, userId, projectId))) throw new Forbidden();
  const rows = await db.query<{ id: string; name: string; key_name: string | null }>(
    `SELECT DISTINCT e.id, e.name, e.created_at, s.key_name
       FROM environments e
       JOIN projects p ON p.id = e.project_id
       LEFT JOIN memberships m ON m.org_id = p.org_id AND m.user_id = $2
       LEFT JOIN active_access_grants g ON g.project_id = p.id AND g.subject_user_id = $2
            AND (g.environment_id = e.id OR (g.environment_id IS NULL AND NOT e.is_production))
       LEFT JOIN secrets s ON s.environment_id = e.id AND s.deleted_at IS NULL
      WHERE p.id = $1 AND (g.id IS NOT NULL OR (m.id IS NOT NULL AND (NOT e.is_production OR m.role IN ('owner', 'admin'))))
      ORDER BY e.created_at, e.name, s.key_name`,
    [projectId, userId],
  );
  const envs = new Map<string, { ID: string; Name: string; Keys: string[] }>();
  for (const r of rows) {
    const env = envs.get(r.id) ?? { ID: r.id, Name: r.name, Keys: [] };
    envs.set(r.id, env);
    if (r.key_name !== null) env.Keys.push(r.key_name);
  }
  return [...envs.values()];
}

// updateEnvironment renames an environment or changes its production flag. Only an org owner or admin may.
export async function updateEnvironment(db: Db, userId: string, envId: string, name: string, production: boolean): Promise<Environment> {
  const env = await db.one<Environment>(
    `UPDATE environments e SET name = $1, is_production = $2
       FROM projects p JOIN memberships m ON m.org_id = p.org_id
      WHERE e.id = $3 AND p.id = e.project_id AND m.user_id = $4 AND m.role IN ('owner', 'admin')
     RETURNING ${envColumns}`,
    [name, production, envId, userId],
  );
  if (!env) throw new Forbidden();
  return env;
}

// deleteEnvironment removes an environment and its secrets. Only an org owner or admin may.
export async function deleteEnvironment(db: Db, userId: string, envId: string): Promise<void> {
  const changed = await db.exec(
    `DELETE FROM environments e USING projects p, memberships m
      WHERE e.id = $1 AND p.id = e.project_id AND m.org_id = p.org_id
        AND m.user_id = $2 AND m.role IN ('owner', 'admin')`,
    [envId, userId],
  );
  if (changed === 0) throw new Forbidden();
}

// findProjectByName finds one of the user's projects by name. The error lists their projects, to spot a typo.
export async function findProjectByName(db: Db, userId: string, name: string): Promise<Project> {
  const projects = await listProjects(db, userId);
  const found = projects.find((p) => p.Name === name);
  if (found) return found;
  if (projects.length === 0) throw new NotFound(`no project named ${quote(name)}, and this account has no projects`);
  throw new NotFound(`no project named ${quote(name)}; this account can see: ${projects.map((p) => p.Name).join(", ")}`);
}

// findEnvironmentByName finds an environment in a project. The name may be empty if there is only one.
export async function findEnvironmentByName(db: Db, userId: string, projectId: string, name: string): Promise<Environment> {
  const environments = await listEnvironments(db, userId, projectId);
  if (environments.length === 0) throw new NotFound("this project has no environments yet");
  const names = environments.map((e) => e.Name).join(", ");
  const found = environments.find((e) => e.Name === name);
  if (found) return found;
  if (name === "") {
    if (environments.length === 1) return environments[0];
    throw new NotFound(`this project has several environments, so one must be named: ${names}`);
  }
  throw new NotFound(`no environment named ${quote(name)} in this project; it has: ${names}`);
}

// describeEnvironment returns an environment's name and its project's name, with no permission check.
export async function describeEnvironment(db: Db, envId: string) {
  const row = await db.one(
    `SELECT e.name AS env_name, p.name AS project_name, p.id AS project_id
       FROM environments e JOIN projects p ON p.id = e.project_id WHERE e.id = $1`,
    [envId],
  );
  if (!row) throw new NotFound("environment not found");
  return { envName: row.env_name as string, projectName: row.project_name as string, projectId: row.project_id as string };
}

// projectOfEnvironment returns the project an environment belongs to, or "" if there is none.
export async function projectOfEnvironment(db: Db, envId: string): Promise<string> {
  const row = await db.one(`SELECT project_id FROM environments WHERE id = $1`, [envId]).catch(() => undefined);
  return row ? String(row.project_id) : "";
}

// canView: a member of the project's organization, or anyone with a grant on it.
export function canView(db: Db, userId: string, projectId: string) {
  return exists(db,
    `SELECT EXISTS (
       SELECT 1 FROM projects p
         LEFT JOIN memberships m ON m.org_id = p.org_id AND m.user_id = $2
         LEFT JOIN active_access_grants g ON g.project_id = p.id AND g.subject_user_id = $2
        WHERE p.id = $1 AND (m.id IS NOT NULL OR g.id IS NOT NULL)
     ) AS ok`, [projectId, userId]);
}

// canWrite (project-wide data, like the key-value store): a member, or anyone with a write or manage grant.
export function canWrite(db: Db, userId: string, projectId: string) {
  return exists(db,
    `SELECT EXISTS (
       SELECT 1 FROM projects p
         LEFT JOIN memberships m ON m.org_id = p.org_id AND m.user_id = $2
         LEFT JOIN active_access_grants g ON g.project_id = p.id AND g.subject_user_id = $2 AND g.permission IN ('write', 'manage')
        WHERE p.id = $1 AND (m.id IS NOT NULL OR g.id IS NOT NULL)
     ) AS ok`, [projectId, userId]);
}

// canManage: an org owner or admin, or anyone with a manage grant. Same semantics as
// invitations.canManage: project-wide operations (envId "") require an org owner/admin or a
// manage grant with no environment; a non-empty envId (which must belong to the project) also
// allows a manage grant scoped to that environment. Default envId is project-wide so existing
// callers that omit it get the strict behaviour.
export function canManage(db: Db, userId: string, projectId: string, envId = "") {
  return exists(db,
    `SELECT EXISTS (
       SELECT 1 FROM projects p
         WHERE p.id = $1
           AND (EXISTS (SELECT 1 FROM memberships m WHERE m.org_id = p.org_id AND m.user_id = $2 AND m.role IN ('owner', 'admin'))
             OR EXISTS (SELECT 1 FROM active_access_grants g WHERE g.project_id = p.id AND g.subject_user_id = $2 AND g.permission = 'manage'
                   AND (g.environment_id IS NULL OR g.environment_id = NULLIF($3::text, '')::uuid)
                   AND (NULLIF($3::text, '') IS NOT NULL OR g.environment_id IS NULL)))
           AND (NULLIF($3::text, '') IS NULL
             OR EXISTS (SELECT 1 FROM environments e WHERE e.id = NULLIF($3::text, '')::uuid AND e.project_id = p.id))
     ) AS ok`, [projectId, userId || null, envId || ""]);
}

function isOrgAdmin(db: Db, userId: string, orgId: string) {
  return exists(db,
    `SELECT EXISTS (SELECT 1 FROM memberships WHERE user_id = $1 AND org_id = $2 AND role IN ('owner', 'admin')) AS ok`,
    [userId, orgId]);
}

// exists runs a SELECT EXISTS ... AS ok query; any error counts as false.
async function exists(db: Db, sql: string, params: unknown[]): Promise<boolean> {
  const row = await db.one(sql, params).catch(() => undefined);
  return Boolean(row?.ok);
}

// quote formats a name the way Go's %q does, for error messages.
export function quote(value: string) {
  return JSON.stringify(value);
}
