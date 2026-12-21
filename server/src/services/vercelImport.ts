// Review and import selected Vercel variables without returning values to the browser.
import type { Deps } from "../deps";
import type { Row } from "../db";
import { allow } from "./access";
import { markOf, ScopeMoved, withCipher, type Who } from "./keys";
import { checkSecretMap, writeVersion } from "./secrets";
import { vercelClient, VercelError, vercelSettings } from "./vercel";

function reason(item: Row, local: Set<string>) {
  if (local.has(item.key)) return "Already in Envi";
  if (item.gitBranch || item.customEnvironmentIds?.length || item.target.length !== 1)
    return "Shared or branch-specific";
  if (item.comment?.startsWith("Managed by Envi ") || item.configurationId)
    return "Managed by an integration";
  if (!["plain", "encrypted"].includes(item.type) || !/^[\w-]+$/.test(item.id || ""))
    return "Unavailable from Vercel";
  return null;
}

export async function reviewVariables(
  deps: Deps,
  who: Who,
  mapping: string,
  keys?: string[],
  expectedEnvironment?: string,
) {
  const settings = vercelSettings(deps.config);
  const link = await deps.db.one(
    `SELECT ve.environment_id,ve.target,vp.remote_project_id,vi.installation_id,vi.team_id
    FROM vercel_environments ve JOIN vercel_projects vp ON vp.project_id=ve.project_id
    JOIN vercel_installations vi ON vi.id=vp.installation_id
    JOIN memberships m ON m.org_id=vi.org_id AND m.role IN ('admin','owner')
    WHERE ve.id=$1 AND m.user_id=$2`,
    [mapping, who.userId],
  );
  if (!settings || !link) throw new VercelError("Select a linked environment you manage.");
  const env = link.environment_id;
  if (expectedEnvironment !== undefined && expectedEnvironment !== env)
    throw new VercelError("The mapping changed. Review variables again.");
  await allow(deps.db, who.userId, env, "manage");
  const call = await vercelClient(settings, link.installation_id, link.team_id);
  const path = "/projects/" + link.remote_project_id + "/env";
  const list = await call("/v9" + path);
  if (!Array.isArray(list?.envs))
    throw new VercelError("Variable list unavailable. Check Vercel permissions.");
  const rows: Row[] = list.envs.filter(
    (v: Row) => typeof v.key === "string" && Array.isArray(v.target) && v.target.includes(link.target),
  );
  const existing = await deps.db.query(
    "SELECT key_name FROM secrets WHERE environment_id=$1 AND deleted_at IS NULL",
    [env],
  );
  const local = new Set(existing.map((row) => row.key_name));
  if (!keys) return { variables: rows.map((v) => ({ key: v.key, reason: reason(v, local) })) };
  const values: Record<string, string> = Object.create(null);
  const selected: Row[] = [];
  for (const key of keys) {
    const item = rows.find((v) => v.key === key && !reason(v, local));
    if (!item) throw new VercelError("The selection changed. Review variables again.");
    const data = item.type === "plain" ? item : await call("/v1" + path + "/" + item.id);
    if (
      data?.id !== item.id ||
      data.key !== key ||
      data.type !== item.type ||
      (data.decrypted === false && item.type === "encrypted") ||
      typeof data.value !== "string" ||
      !Array.isArray(data.target) ||
      data.target[0] !== link.target ||
      reason(data, local)
    ) {
      throw new VercelError("Vercel did not return a readable value. Check the selection and permissions.");
    }
    values[key] = data.value;
    selected.push(item);
  }
  const problem = checkSecretMap(values);
  if (problem) throw new VercelError(problem);
  await withCipher(deps, who, { kind: "environment", id: env }, true, (cipher) =>
    deps.db.transaction(async (tx) => {
      const locked = await tx.one(
        "SELECT id FROM vercel_environments WHERE id=$1 AND environment_id=$2 FOR UPDATE",
        [mapping, env],
      );
      if (!locked) throw new VercelError("The mapping changed. Refresh and review again.");
      await allow(tx, who.userId, env, "manage");
      const state = await tx.one<{ encryption: string; key_version: number }>(
        "UPDATE environments SET revision=revision+1 WHERE id=$1 RETURNING encryption,key_version",
        [env],
      );
      if (!state || markOf(state) !== cipher.mark) throw new ScopeMoved();
      if (
        await tx.one(
          "SELECT 1 FROM secrets WHERE environment_id=$1 AND key_name=ANY($2::text[]) AND deleted_at IS NULL",
          [env, keys],
        )
      ) {
        throw new VercelError("A secret already exists. Review variables again.");
      }
      for (const item of selected) {
        await writeVersion(tx, cipher, who.userId, env, item.key, values[item.key]);
        await tx.exec(
          `INSERT INTO vercel_variables(mapping_id,key_name,remote_id,remote_updated,version_id,imported)
        SELECT $1,key_name,$2,$3,current_version_id,true FROM secrets WHERE environment_id=$4 AND key_name=$5`,
          [mapping, item.id, item.updatedAt ?? null, env, item.key],
        );
      }
      await tx.exec("INSERT INTO vercel_sync_runs(mapping_id,result,detail) VALUES($1,'Imported',$2)", [
        mapping,
        keys.length + " from Vercel",
      ]);
    }),
  );
  return { imported: keys.length };
}
