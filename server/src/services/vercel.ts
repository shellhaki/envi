// Vercel installations import projects and sync explicitly enabled environments.
import type { Config } from "../config";
import { aesCipher } from "../crypto";
import type { Queryable, Row } from "../db";
import type { Deps } from "../deps";
import { allow } from "./access";
import { openDataKey, secretBound, type Who } from "./keys";

type Settings = NonNullable<Config["vercel"]>;

export function vercelSettings(config: Config): Settings | undefined {
  const settings = config.vercel;
  if (!settings?.clientId || !settings.secret || !/^[a-f0-9]{64}$/i.test(settings.syncKey)) return;
  let slug = settings.slug.replace(/\/$/, "");
  const match = /^(?:https:\/\/)?vercel\.com\/(?:integrations|marketplace)\/([a-z0-9-]{1,32})(?:\/new)?$/.exec(slug);
  if (match) slug = match[1];
  if (!/^[a-z0-9-]{1,32}$/.test(slug)) return;
  return { ...settings, slug };
}

export const vercelCipher = (settings: Settings) => aesCipher(Buffer.from(settings.syncKey, "hex"), true);
export const vercelRedirect = (config: Config) => config.vercel?.redirectUrl || new URL("/vercel/callback", config.webUrl).href;

export class VercelError extends Error {}

class RemoteChange extends VercelError {
  constructor(readonly key: string) {
    super(key + " changed in Vercel. Review it before resuming sync.");
  }
}

async function request(path: string, init: RequestInit) {
  let response: Response;
  try {
    response = await fetch("https://api.vercel.com" + path, {
      // Workers supports manual redirect handling. Reject 3xx below without forwarding credentials.
      ...init, redirect: "manual", signal: AbortSignal.timeout(12_000),
    });
  } catch {
    throw new VercelError("Vercel could not be reached. Check the connection and retry.");
  }
  if (response.status >= 300 && response.status < 400) {
    throw new VercelError("Vercel returned an unexpected redirect. The request was stopped.");
  }
  if (!response.ok) throw new VercelError(`Vercel returned HTTP ${response.status}. Check the integration scopes and project access.`);
  const body = await response.text();
  try { return body.trim() ? JSON.parse(body) : null; }
  catch { throw new VercelError("Vercel returned an unexpected response."); }
}

export async function exchangeVercelCode(settings: Settings, config: Config, code: string) {
  const data = await request("/v2/oauth/access_token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: settings.clientId, client_secret: settings.secret,
      code, redirect_uri: vercelRedirect(config),
    }),
  });
  if (!/^icfg_[a-zA-Z0-9]+$/.test(data?.installation_id ?? "") ||
      (data.team_id != null && !/^team_[a-zA-Z0-9]+$/.test(data.team_id))) {
    throw new VercelError("Vercel did not return a valid installation.");
  }
  return { installation: data.installation_id as string, team: (data.team_id ?? null) as string | null };
}

export async function vercelClient(settings: Settings, installation: string, team: string | null) {
  const data = await request("/v2/oauth/access_token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: "Basic " + Buffer.from(settings.clientId + ":" + settings.secret).toString("base64"),
    },
    body: new URLSearchParams({ grant_type: "client_credentials", installation_id: installation }),
  });
  if (typeof data?.access_token !== "string" || !data.access_token) {
    throw new VercelError("Vercel did not issue an installation token.");
  }
  return function call(path: string, method = "GET", body?: unknown, params: Record<string, string> = {}) {
    const query = new URLSearchParams({ ...params, ...(team ? { teamId: team } : {}) });
    return request(path + (query.size ? "?" + query : ""), {
      method, headers: { Authorization: "Bearer " + data.access_token, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  };
}

export async function selectedVercelProjects(call: Awaited<ReturnType<typeof vercelClient>>, installation: string, slug: string | null, teamId: string) {
  const configuration = await call("/v1/integrations/configuration/" + installation, "GET", undefined, slug ? { slug } : { teamId });
  if (configuration?.ownerId !== teamId) {
    throw new VercelError("The installation does not match the selected Vercel team. Check the team slug and reconnect.");
  }
  const projects = configuration?.projects;
  if (configuration?.projectSelection !== "selected" || !Array.isArray(projects) ||
      !projects.length || projects.length > 100 || !projects.every(id => typeof id === "string" && /^prj_[a-zA-Z0-9]+$/.test(id))) {
    throw new VercelError("Choose Specific Projects in Vercel and select the projects to connect.");
  }
  return projects as string[];
}

export const mappingBound = (id: string, version: number) => `vercel-sync|${id}|${version}`;

export async function grantVercelSync(deps: Deps, row: Row, who: Who) {
  const settings = vercelSettings(deps.config);
  if (!settings) throw new VercelError("Vercel sync is not configured.");
  if (row.encryption === "master") return null;
  const key = await openDataKey(deps, who, { kind: "environment", id: row.environment_id }, Number(row.key_version));
  return (await vercelCipher(settings)).seal(Buffer.from(key).toString("base64"), mappingBound(row.id, Number(row.key_version)));
}

export async function syncVercelEnvironments(deps: Deps) {
  const settings = vercelSettings(deps.config);
  if (!settings) return;
  for (let i = 0; i < 4; i++) {
    const worked = await deps.db.transaction(async tx => {
      const job = await tx.one(`SELECT ve.*, e.revision, e.encryption current_encryption, e.key_version current_key_version,
            vp.remote_project_id, vi.installation_id, vi.team_id
        FROM vercel_environments ve JOIN environments e ON e.id=ve.environment_id
        JOIN vercel_projects vp ON vp.project_id=ve.project_id
        JOIN vercel_installations vi ON vi.id=vp.installation_id
        WHERE ve.enabled AND ve.error IS NULL AND (ve.applied_revision < e.revision OR ve.checked_at IS NULL OR ve.checked_at < now()-interval '15 minutes')
        ORDER BY (ve.applied_revision < e.revision) DESC,ve.checked_at NULLS FIRST LIMIT 1 FOR UPDATE OF ve SKIP LOCKED`);
      if (!job) return false;
      try {
        const changes = await syncEnvironment(deps, tx, settings, job);
        if (job.applied_revision !== job.revision || changes || job.needs_redeploy) {
          await tx.exec("INSERT INTO vercel_sync_runs(mapping_id,result,detail) VALUES($1,'Synced',$2)",
            [job.id, changes + (changes === 1 ? " change" : " changes") + (job.redeploy && (job.needs_redeploy || changes) ? " · Redeploy requested" : "")]);
        }
      } catch (error) {
        const message = error instanceof VercelError ? error.message : "Sync could not finish. Check access and retry.";
        await tx.exec("UPDATE vercel_environments SET error=$2,checked_at=now(),conflict_key=$3 WHERE id=$1", [job.id, message,error instanceof RemoteChange ? error.key : null]);
        await tx.exec("INSERT INTO vercel_sync_runs(mapping_id,result,detail) VALUES($1,'Stopped',$2)", [job.id,message]);
      }
      await tx.exec(`DELETE FROM vercel_sync_runs WHERE id IN (
        SELECT id FROM vercel_sync_runs WHERE mapping_id=$1 ORDER BY occurred_at DESC OFFSET 30)`, [job.id]);
      return true;
    });
    if (!worked) break;
  }
}

async function syncEnvironment(deps: Deps, tx: Queryable, settings: Settings, job: Row) {
  try { await allow(tx, job.authorized_by, job.environment_id, "manage"); }
  catch { throw new VercelError("The environment manager must reauthorize sync."); }
  if (job.current_encryption !== job.encryption || job.current_key_version !== job.key_version) {
    throw new VercelError("The environment key changed. Enable sync again to authorize the current key.");
  }

  const cipher = job.encryption === "master" ? deps.cipher : await aesCipher(
    Buffer.from(await (await vercelCipher(settings)).open(job.sealed_key, mappingBound(job.id, Number(job.key_version))), "base64"), true,
  );
  const secrets = await tx.query(`SELECT s.key_name, v.id, v.ciphertext
    FROM secrets s JOIN secret_versions v ON v.id=s.current_version_id
    WHERE s.environment_id=$1 AND s.deleted_at IS NULL ORDER BY s.key_name`, [job.environment_id]);
  const managed = await tx.query("SELECT * FROM vercel_variables WHERE mapping_id=$1", [job.id]);
  const call = await vercelClient(settings, job.installation_id, job.team_id);
  const path = "/projects/" + job.remote_project_id + "/env";
  const list = await call("/v9" + path);
  if (!Array.isArray(list?.envs)) throw new VercelError("Vercel did not return a variable inventory.");
  const label = "Managed by Envi " + job.id;
  const byName = new Map(managed.map(row => [row.key_name, row]));
  const remote = (name: string) => list.envs.find((item: Row) => item.key === name &&
    (byName.get(name)?.imported ? byName.get(name)?.remote_id === item.id : item.comment === label) && !item.gitBranch && !item.customEnvironmentIds?.length &&
    Array.isArray(item.target) && item.target.length === 1 && item.target[0] === job.target);
  const remotePath = (id: unknown) => {
    if (typeof id !== "string" || !/^[a-zA-Z0-9_-]+$/.test(id)) throw new VercelError("Vercel returned an invalid variable ID.");
    return "/v9" + path + "/" + id;
  };

  // Preflight the whole target before mutating anything. A renamed, removed or
  // externally edited variable needs human review even when Envi hasn't changed.
  for (const previous of managed) {
    const item = remote(previous.key_name);
    if (!item || item.id !== previous.remote_id) {
      if (list.envs.some((v: Row) => v.id === previous.remote_id)) {
        throw new VercelError(previous.key_name + " changed scope in Vercel. Restore its original name and target before retrying.");
      }
      throw new RemoteChange(previous.key_name);
    }
    if (previous.remote_updated != null && String(item.updatedAt) !== previous.remote_updated) {
      throw new RemoteChange(previous.key_name);
    }
    if (previous.remote_updated == null && item.updatedAt != null) {
      await tx.exec("UPDATE vercel_variables SET remote_updated=$3 WHERE mapping_id=$1 AND key_name=$2", [job.id,item.key,item.updatedAt]);
    }
  }
  for (const entry of secrets) {
    if ((!byName.has(entry.key_name) || !remote(entry.key_name)) && list.envs.some((v: Row) => v.key === entry.key_name && !v.gitBranch && v.target?.includes(job.target))) {
      throw new VercelError(entry.key_name + " already exists in Vercel. Rename one of the keys before retrying.");
    }
  }
  let changes = 0;
  const markChanged = () => tx.exec("UPDATE vercel_environments SET needs_redeploy=true WHERE id=$1", [job.id]);
  for (const entry of secrets) {
    const previous = managed.find(item => item.key_name === entry.key_name);
    const variable = remote(entry.key_name);
    if (variable && previous?.remote_id === variable.id && previous?.version_id === entry.id) continue;
    const value = await cipher.open(entry.ciphertext, secretBound(job.environment_id, entry.key_name));
    let remoteId, updated;
    if (variable) {
      const patched = await call(remotePath(variable.id), "PATCH", { value });
      updated = patched?.updatedAt;
      remoteId = variable.id;
    } else {
      const created = await call("/v10" + path, "POST", {
        key: entry.key_name, value, type: "sensitive", target: [job.target], comment: label,
      });
      remoteId = created?.created?.id ?? created?.id;
      updated = created?.created?.updatedAt ?? created?.updatedAt;
      remotePath(remoteId);
    }
    if (updated == null) {
      const after = await call("/v9" + path);
      updated = after?.envs?.find((v: Row) => v.id === remoteId)?.updatedAt;
    }
    await tx.exec(`INSERT INTO vercel_variables(mapping_id,key_name,remote_id,version_id,remote_updated) VALUES($1,$2,$3,$4,$5)
        ON CONFLICT(mapping_id,key_name) DO UPDATE SET remote_id=excluded.remote_id,version_id=excluded.version_id,remote_updated=excluded.remote_updated`,
      [job.id, entry.key_name, remoteId, entry.id, updated ?? null]);
    changes++;
    await markChanged();
  }
  // Only delete variables tracked by this mapping. A remote comment alone is insufficient.
  const knownNames = new Set<string>(managed.map(v => v.key_name));
  for (const name of knownNames) {
    if (secrets.some(entry => entry.key_name === name)) continue;
    const variable = remote(name);
    if (variable) {
      await call(remotePath(variable.id), "DELETE");
      changes++;
      await markChanged();
    }
    await tx.exec("DELETE FROM vercel_variables WHERE mapping_id=$1 AND key_name=$2", [job.id, name]);
  }
  if (job.redeploy && (changes || job.needs_redeploy) && job.target !== "development") {
    await redeployVercel(tx, call, job);
  }
  await tx.exec(`UPDATE vercel_environments SET applied_revision=$2,checked_at=now(),needs_redeploy=false,
    synced_at=CASE WHEN applied_revision<>$2 OR $3 THEN now() ELSE synced_at END WHERE id=$1`, [job.id,job.revision,changes>0]);
  return changes;
}

async function redeployVercel(tx: Queryable, call: Awaited<ReturnType<typeof vercelClient>>, job: Row) {
  const target = job.target === "production" ? "production" : "staging";
  const list = await call("/v6/deployments", "GET", undefined, {
    projectId: job.remote_project_id, state: "READY", limit: "20",
  });
  const previous = list?.deployments?.find((d: Row) => d.projectId === job.remote_project_id &&
    (target === "production" ? d.target === "production" : [null, "staging", "preview"].includes(d.target)) &&
    !d.customEnvironment && !d.prebuilt && /^dpl_[a-zA-Z0-9]+$/.test(d.uid ?? ""));
  if (!previous) throw new VercelError("Secrets synced. Create an initial deployment on this Vercel target before enabling redeploys.");
  try {
    const deployment = await call("/v13/deployments", "POST", {
      name: previous.name, project: job.remote_project_id, deploymentId: previous.uid, target,
    });
    if (deployment?.target !== target || !/^dpl_[a-zA-Z0-9]+$/.test(deployment?.id ?? "")) {
      throw new VercelError("Vercel returned an unexpected deployment target. Check the deployment in Vercel.");
    }
    await tx.exec("UPDATE vercel_environments SET deployment_id=$2 WHERE id=$1", [job.id, deployment.id]);
  } catch {
    throw new VercelError("Secrets synced. Redeploy could not be confirmed. Check Deployments in Vercel before retrying.");
  }
}
