import { reviewVariables } from "../services/vercelImport";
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
       ve.target,ve.conflict_key,ve.environment_id,ve.synced_at,ve.error,ve.deployment_id,p.id project_id,p.name project,
       CASE WHEN NOT ve.enabled AND ve.applied_revision=-1 AND NOT EXISTS
         (SELECT 1 FROM vercel_variables WHERE mapping_id=ve.id)
         THEN COALESCE((SELECT json_agg(json_build_object('id',alt.id,'name',alt.name) ORDER BY alt.name)
           FROM environments alt WHERE alt.project_id=p.id AND alt.is_production=(ve.target='production')
             AND NOT EXISTS (SELECT 1 FROM vercel_environments used WHERE used.environment_id=alt.id)), '[]')
         ELSE '[]'::json END AS alternatives,
       vi.team_slug, e.name environment, ve.checked_at, ve.applied_revision < e.revision pending,
       (SELECT count(*)::int FROM secrets s WHERE s.environment_id=e.id AND s.deleted_at IS NULL) secret_count,
       COALESCE((SELECT json_agg(run) FROM (SELECT occurred_at,result,detail FROM vercel_sync_runs
          WHERE mapping_id=ve.id ORDER BY occurred_at DESC LIMIT 5) run),'[]') history
    FROM vercel_installations vi JOIN vercel_projects vp ON vp.installation_id=vi.id
    JOIN projects p ON p.id=vp.project_id JOIN vercel_environments ve ON ve.project_id=p.id
    JOIN environments e ON e.id=ve.environment_id
    JOIN memberships m ON m.org_id=vi.org_id AND m.user_id=$1 AND m.role IN ('owner','admin')
    ORDER BY p.name,ve.target`, [user]);
  return c.json({ configured: !!vercelSettings(deps.config), teamConfigured: !!deps.config.vercel?.dashboardTeam, orgs, mappings });
}

type Attempt = { team?: string; user: string; org: string; code?: string; next?: string };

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
      const team = settings.dashboardTeam || body.team;
      if (typeof team !== "string" || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(team)) return invalid(c);
      const attempt = randomToken();
      await deps.redis.set("vercel:" + attempt, JSON.stringify({ user, org: body.org, team }), 900);
      return c.json({ attempt, url: `https://vercel.com/${team}/~/integrations/${settings.slug}` });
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
          (body.state == null && !!attempt.team);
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
      // Dashboard installs may omit state. Scope the lookup to the team chosen
      // before redirect and check the installation owner before any writes.
      if (!attempt.team || !connection.team) return invalid(c);
      const call = await vercelClient(settings, connection.installation, null);
      const projects = await selectedVercelProjects(call, connection.installation, attempt.team, connection.team);
      // Index by the selected Vercel project IDs. Never attach an existing Envi
      // project based on name, and never import a project outside the install.
      const imported: { id: string; name: string }[] = [];
      for (const id of projects) {
        const project = await call("/v9/projects/" + id, "GET", undefined, { teamId: connection.team });
        if (project?.id !== id || typeof project.name !== "string" || !project.name) {
          throw new VercelError("Vercel did not return a selected project. Check Projects read access.");
        }
        imported.push({ id, name: project.name });
      }
      await deps.db.transaction(async tx => {
        if (!await canManage(tx, user, attempt.org)) throw new VercelError("Workspace access changed.");
        const item = await tx.one(`INSERT INTO vercel_installations(org_id,installation_id,team_id,team_slug) VALUES($1,$2,$3,$4)
          ON CONFLICT(installation_id) DO UPDATE SET team_id=excluded.team_id,team_slug=excluded.team_slug
          WHERE vercel_installations.org_id=excluded.org_id RETURNING id`, [attempt.org, connection.installation, connection.team, attempt.team]);
        if (!item) throw new VercelError("This Vercel installation is already linked to another workspace.");
        for (const project of imported) await importProject(tx, item.id, attempt.org, project);
        await tx.exec(`UPDATE vercel_environments SET enabled=false,sealed_key=NULL,authorized_by=NULL
          WHERE project_id IN (SELECT project_id FROM vercel_projects
          WHERE installation_id=$1 AND NOT(remote_project_id=ANY($2::text[])))`, [item.id, projects]);
      });
      return c.json({ imported: imported.length, next: attempt.next });
    }

    if (body.action === "inventory" || body.action === "import") {
      if (!uuid(body.mapping)) return invalid(c);
      const keys = body.action === "import" ? body.keys : undefined;
      if (body.action === "import" && (!Array.isArray(keys) || !keys.length || keys.length > 25 ||
          !keys.every(k => typeof k === "string") || new Set(keys).size !== keys.length)) return invalid(c);
      return c.json(await reviewVariables(deps, whoOf(c), body.mapping, keys, body.environment));
    }

    if (body.action === "discover" || body.action === "addProjects") {
      if (!uuid(body.installation)) return invalid(c);
      const account = await deps.db.one(`SELECT vi.* FROM vercel_installations vi
        JOIN memberships m ON m.org_id=vi.org_id AND m.role IN ('owner','admin')
        WHERE vi.id=$1 AND m.user_id=$2`, [body.installation,user]);
      if (!account) return blocked(c);
      if (!account.team_id) throw new VercelError("Reconnect this team to discover additional projects.");
      const call = await vercelClient(settings, account.installation_id, null);
      const ids = await selectedVercelProjects(call, account.installation_id, account.team_slug, account.team_id);
      const known = await deps.db.query("SELECT remote_project_id FROM vercel_projects WHERE installation_id=$1", [account.id]);
      const available = ids.filter(id => !known.some(row => row.remote_project_id === id));
      const adding = body.action === "addProjects";
      if (adding && (!Array.isArray(body.projects) || !body.projects.length || body.projects.length > 25 ||
          !body.projects.every((id: string) => available.includes(id)) ||
          new Set(body.projects).size !== body.projects.length)) return invalid(c);
      const projects: { id: string; name: string }[] = [];
      for (const id of adding ? body.projects : available) {
        const item = await call("/v9/projects/" + id, "GET", undefined, { teamId: account.team_id });
        if (item?.id !== id || typeof item.name !== "string") throw new VercelError("Check project access in Vercel.");
        projects.push({ id, name: item.name });
      }
      if (adding) await deps.db.transaction(async tx => {
        if (!await canManage(tx,user,account.org_id)) throw new VercelError("Workspace access changed.");
        for (const item of projects) await importProject(tx,account.id,account.org_id,item);
      });
      return c.json({ projects });
    }

    if (body.action === "disconnect") {
      if (!uuid(body.installation)) return invalid(c);
      const affected = await deps.db.exec(`DELETE FROM vercel_installations vi WHERE id=$1 AND EXISTS
        (SELECT 1 FROM memberships m WHERE m.org_id=vi.org_id AND m.user_id=$2 AND m.role IN ('owner','admin'))`, [body.installation, user]);
      if (!affected) return blocked(c);
      return c.json({ ok: true });
    }

    if (body.action === "map") {
      if (!uuid(body.mapping) || !uuid(body.environment)) return invalid(c);
      const changed = await deps.db.exec(`UPDATE vercel_environments ve SET environment_id=e.id
        FROM environments e JOIN projects p ON p.id=e.project_id
        JOIN memberships m ON m.org_id=p.org_id AND m.role IN ('owner','admin')
        WHERE ve.id=$1 AND e.id=$2 AND m.user_id=$3 AND ve.project_id=p.id
          AND NOT ve.enabled AND ve.applied_revision=-1 AND e.is_production=(ve.target='production')
          AND NOT EXISTS (SELECT 1 FROM vercel_variables WHERE mapping_id=ve.id)
          AND NOT EXISTS (SELECT 1 FROM vercel_environments used WHERE used.environment_id=e.id)`,
        [body.mapping,body.environment,user]);
      if (!changed) throw new VercelError("Choose an unused environment in the same project before importing or syncing.");
      return c.json({ok:true});
    }

    if (body.action !== "restore" && body.action !== "configure" && body.action !== "retry") return invalid(c);
    if (!uuid(body.mapping) || (body.action === "configure" &&
      (typeof body.enabled !== "boolean" || typeof body.redeploy !== "boolean"))) return invalid(c);
    await deps.db.transaction(async tx => {
      const row = await tx.one(`SELECT ve.*,e.encryption active_encryption,e.key_version active_version
        FROM vercel_environments ve JOIN environments e ON e.id=ve.environment_id
        JOIN projects p ON p.id=ve.project_id JOIN memberships m ON m.org_id=p.org_id
        WHERE ve.id=$1 AND m.user_id=$2 AND m.role IN ('owner','admin') FOR UPDATE OF ve`, [body.mapping, user]);
      if (!row) throw new VercelError("Environment mapping is unavailable.");
      if (body.environment !== undefined && body.environment !== row.environment_id) {
        throw new VercelError("The mapping changed. Refresh and review the environment.");
      }
      if (body.action === "restore") {
        if (!row.enabled || !row.conflict_key || row.conflict_key !== body.key) {
          throw new VercelError("The conflict changed. Refresh before retrying.");
        }
        const link = await tx.one(`SELECT vi.team_id,vi.installation_id,vp.remote_project_id,v.remote_id
          FROM vercel_variables v JOIN vercel_environments ve ON ve.id=v.mapping_id
          JOIN vercel_projects vp ON vp.project_id=ve.project_id
          JOIN vercel_installations vi ON vi.id=vp.installation_id
          WHERE v.mapping_id=$1 AND v.key_name=$2`,[row.id,body.key]);
        if (!link) throw new VercelError("Refresh the project and review the conflict again.");
        const call = await vercelClient(settings,link.installation_id,link.team_id);
        const list = await call("/v9/projects/"+link.remote_project_id+"/env");
        if (!Array.isArray(list?.envs)) throw new VercelError("Could not verify Vercel variables.");
        const item = list.envs.find((v:Row)=>v.id===link.remote_id);
        if (item) {
          await tx.exec("UPDATE vercel_variables SET version_id=NULL,remote_updated=$3 WHERE mapping_id=$1 AND key_name=$2",
            [row.id,body.key,item.updatedAt ?? null]);
        } else {
          await tx.exec("DELETE FROM vercel_variables WHERE mapping_id=$1 AND key_name=$2",[row.id,body.key]);
        }
      }
      if (body.action === "retry" || body.action === "restore") {
        await tx.exec("UPDATE vercel_environments SET error=NULL,conflict_key=NULL,checked_at=NULL WHERE id=$1 AND enabled", [row.id]);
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
            authorized_by=$5,encryption=$6,key_version=$7,error=NULL,conflict_key=NULL,checked_at=NULL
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
