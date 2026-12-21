import { randomToken } from "../crypto";
import type { Queryable, Row } from "../db";
import { fail, whoOf, type Ctx } from "../http";
import { KeyMissing } from "../errors";
import { cipherFor } from "../services/keys";
import {
  exchangeVercelCode, grantVercelSync, selectedVercelProjects, syncVercelEnvironments,
  vercelCipher, vercelClient, vercelSettings, VercelError,
} from "../services/vercel";

const uuid = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
const nonce = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const blocked = (c: Ctx) => fail(c, 403, "forbidden", "Workspace owner or administrator required");
const invalid = (c: Ctx) => fail(c, 400, "invalid", "Check the Vercel connection and environment");

async function canManage(db: Queryable, user: string, org: string) {
  return !!await db.one("SELECT 1 FROM memberships WHERE org_id=$1 AND user_id=$2 AND role IN ('owner','admin')", [org, user]);
}

export async function dashboard(c: Ctx) {
  c.header("Cache-Control", "no-store");
  const { deps } = c.env;
  const user = c.get("userId");
  if (!user || c.get("userPermission")) return blocked(c);
  const orgs = await deps.db.query(`SELECT o.id,o.name FROM organizations o JOIN memberships m ON m.org_id=o.id
    WHERE m.user_id=$1 AND m.role IN ('owner','admin') ORDER BY o.name`, [user]);
  const mappings = await deps.db.query(`SELECT vi.org_id,vi.id installation,ve.id,ve.enabled,ve.redeploy,
       ve.target,ve.environment_id,ve.synced_at,ve.error,ve.deployment_id,p.id project_id,p.name project,
       ve.applied_revision < e.revision pending
    FROM vercel_installations vi JOIN vercel_projects vp ON vp.installation_id=vi.id
    JOIN projects p ON p.id=vp.project_id JOIN vercel_environments ve ON ve.project_id=p.id
    JOIN environments e ON e.id=ve.environment_id
    JOIN memberships m ON m.org_id=vi.org_id AND m.user_id=$1 AND m.role IN ('owner','admin')
    ORDER BY p.name,ve.target`, [user]);
  return c.json({ configured: !!vercelSettings(deps.config), orgs, mappings });
}

type Attempt = { user: string; org: string; code?: string; next?: string };

function continuation(value: unknown) {
  if (typeof value !== "string" || value.length > 2048 || !URL.canParse(value)) return undefined;
  const url = new URL(value);
  if (url.origin === "https://vercel.com" && !url.username && !url.password) return url.href;
}

export async function manage(c: Ctx) {
  c.header("Cache-Control", "no-store");
  const { deps } = c.env;
  const settings = vercelSettings(deps.config);
  const user = c.get("userId");
  if (!user || c.get("userPermission")) return blocked(c);
  const body = await c.req.json().catch(() => null);
  if (!body) return invalid(c);
  if (!settings) return fail(c, 503, "unavailable", "Vercel integration is not configured.");

  try {
    if (body.action === "start") {
      if (!uuid(body.org) || !await canManage(deps.db, user, body.org)) return blocked(c);
      const attempt = randomToken();
      await deps.redis.set("vercel:" + attempt, JSON.stringify({ user, org: body.org }), 900);
      const team = settings.dashboardTeam;
      const dashboard = /^[a-z0-9-]+$/.test(team) ? `https://vercel.com/${team}/~/integrations/${settings.slug}` : null;
      return c.json({
        attempt,
        url: dashboard ?? `https://vercel.com/integrations/${settings.slug}/new?${new URLSearchParams({ state: attempt })}`,
      });
    }

    if (body.action === "callback" || body.action === "connect") {
      if (!nonce(body.attempt)) return invalid(c);
      const key = "vercel:" + body.attempt;
      const raw = await deps.redis.get(key);
      if (!raw) return fail(c, 409, "expired", "Start a new Vercel connection.");
      const attempt = JSON.parse(raw) as Attempt;
      if (attempt.user !== user || !await canManage(deps.db, user, attempt.org)) return blocked(c);
      const cipher = await vercelCipher(settings);
      if (body.action === "callback") {
        const stateOK = body.state === body.attempt ||
          (!body.state && /^[a-z0-9-]+$/.test(settings.dashboardTeam));
        if (!stateOK || typeof body.code !== "string" || !body.code || body.code.length > 512 || attempt.code ||
            await deps.redis.incr(key + ":callback", 900) !== 1) return invalid(c);
        attempt.code = (await cipher.seal(body.code, key)).toString("base64");
        attempt.next = continuation(body.next);
        await deps.redis.set(key, JSON.stringify(attempt), 600);
        return c.json({ ok: true });
      }

      if (!attempt.code || await deps.redis.incr(key + ":connect", 900) !== 1) return invalid(c);
      const code = await cipher.open(Buffer.from(attempt.code, "base64"), key);
      await deps.redis.del(key);
      const connection = await exchangeVercelCode(settings, deps.config, code);
      const call = await vercelClient(settings, connection.installation, connection.team);
      const projects = await selectedVercelProjects(call, connection.installation);
      // Index by the selected Vercel project IDs. Never attach an existing Envi
      // project based on name, and never import a project outside the install.
      const imported: { id: string; name: string }[] = [];
      for (const id of projects) {
        const project = await call("/v9/projects/" + id);
        if (project?.id !== id || typeof project.name !== "string" || !project.name) {
          throw new VercelError("Vercel did not return a selected project. Check Projects read access.");
        }
        imported.push({ id, name: project.name });
      }
      await deps.db.transaction(async tx => {
        if (!await canManage(tx, user, attempt.org)) throw new VercelError("Workspace access changed.");
        const item = await tx.one(`INSERT INTO vercel_installations(org_id,installation_id,team_id) VALUES($1,$2,$3)
          ON CONFLICT(installation_id) DO UPDATE SET team_id=excluded.team_id
          WHERE vercel_installations.org_id=excluded.org_id RETURNING id`, [attempt.org, connection.installation, connection.team]);
        if (!item) throw new VercelError("This Vercel installation is already linked to another workspace.");
        for (const project of imported) await importProject(tx, item.id, attempt.org, project);
        await tx.exec(`UPDATE vercel_environments SET enabled=false,sealed_key=NULL,authorized_by=NULL
          WHERE project_id IN (SELECT project_id FROM vercel_projects
          WHERE installation_id=$1 AND NOT(remote_project_id=ANY($2::text[])))`, [item.id, projects]);
      });
      return c.json({ imported: imported.length, next: attempt.next });
    }

    if (body.action === "disconnect") {
      if (!uuid(body.installation)) return invalid(c);
      const affected = await deps.db.exec(`DELETE FROM vercel_installations vi WHERE id=$1 AND EXISTS
        (SELECT 1 FROM memberships m WHERE m.org_id=vi.org_id AND m.user_id=$2 AND m.role IN ('owner','admin'))`, [body.installation, user]);
      if (!affected) return blocked(c);
      return c.json({ ok: true });
    }

    if (body.action !== "configure" && body.action !== "retry") return invalid(c);
    if (!uuid(body.mapping) || (body.action === "configure" &&
      (typeof body.enabled !== "boolean" || typeof body.redeploy !== "boolean"))) return invalid(c);
    await deps.db.transaction(async tx => {
      const row = await tx.one(`SELECT ve.*,e.encryption active_encryption,e.key_version active_version
        FROM vercel_environments ve JOIN environments e ON e.id=ve.environment_id
        JOIN projects p ON p.id=ve.project_id JOIN memberships m ON m.org_id=p.org_id
        WHERE ve.id=$1 AND m.user_id=$2 AND m.role IN ('owner','admin') FOR UPDATE OF ve`, [body.mapping, user]);
      if (!row) throw new VercelError("Environment mapping is unavailable.");
      if (body.action === "retry") {
        await tx.exec("UPDATE vercel_environments SET error=NULL WHERE id=$1 AND enabled AND applied_revision<(SELECT revision FROM environments WHERE id=environment_id)", [row.id]);
        return;
      }
      const enabled = body.enabled === true;
      let active = { encryption: row.active_encryption, key_version: row.active_version };
      if (enabled && active.encryption === "master") {
        // Empty imported environments may get a data key on their first write.
        // Initialize it while a manager is still available to grant sync access.
        await cipherFor(deps, whoOf(c), { kind: "environment", id: row.environment_id }, true);
        active = (await tx.one<{ encryption: string; key_version: number }>(
          "SELECT encryption,key_version FROM environments WHERE id=$1", [row.environment_id],
        )) ?? active;
      }
      const sealed = enabled ? await grantVercelSync(deps, { ...row, ...active }, whoOf(c)) : null;
      await tx.exec(`UPDATE vercel_environments SET enabled=$2,redeploy=$3,sealed_key=$4,
            authorized_by=$5,encryption=$6,key_version=$7,error=NULL
          WHERE id=$1`,
        [row.id, enabled, enabled && body.redeploy && row.target !== "development", sealed,
          enabled ? user : null, enabled ? active.encryption : null, enabled ? active.key_version : null]);
    });
    deps.background(syncVercelEnvironments(deps));
    return c.json({ ok: true });
  } catch (error) {
    return fail(c, 409, "vercel", error instanceof VercelError || error instanceof KeyMissing ? error.message : "Vercel setup could not finish. Check account access and retry.");
  }
}

async function importProject(tx: Queryable, installation: string, org: string, remote: { id: string; name: string }) {
  const existing = await tx.one("SELECT project_id FROM vercel_projects WHERE installation_id=$1 AND remote_project_id=$2", [installation, remote.id]);
  if (existing) return;
  const name = remote.name.slice(0, 80);
  let project = await tx.one(`INSERT INTO projects(org_id,name,description) VALUES($1,$2,'Imported from Vercel')
      ON CONFLICT(org_id,name) DO NOTHING RETURNING id`, [org, name]);
  if (!project) project = await tx.one(`INSERT INTO projects(org_id,name,description) VALUES($1,$2,'Imported from Vercel') RETURNING id`,
    [org, name.slice(0, 63) + " · Vercel " + randomToken().slice(0, 6)]);
  await tx.exec("INSERT INTO vercel_projects(installation_id,remote_project_id,project_id) VALUES($1,$2,$3)", [installation, remote.id, project!.id]);
  for (const target of ["development", "preview", "production"]) {
    const environment = await tx.one("INSERT INTO environments(project_id,name,is_production) VALUES($1,$2,$3) RETURNING id",
      [project!.id, target, target === "production"]);
    await tx.exec("INSERT INTO vercel_environments(project_id,environment_id,target) VALUES($1,$2,$3)", [project!.id, environment!.id, target]);
  }
}
