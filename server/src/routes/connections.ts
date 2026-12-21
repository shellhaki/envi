import { seal } from "../envelope";
import type { Queryable, Row } from "../db";
import { fail, param, whoOf, type Ctx } from "../http";
import { allow } from "../services/access";
import { cipherFor, markOf, secretBound } from "../services/keys";
import { checkSecretMap, writeVersion } from "../services/secrets";

const invalid = (c: Ctx) =>
  fail(c, 400, "invalid", "Check the project, environment and secret names");
const denied = (c: Ctx) => fail(c, 403, "forbidden", "Connection unavailable");
const id = (v: unknown) => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);
// During a rolling upgrade, pre-038 placeholders are required and pre-039
// rows have no guide. Read only those two attributes from the record.
export const optionalField = "COALESCE((to_jsonb(h)->>'optional')::boolean, false)";
const guideField = "COALESCE(to_jsonb(h)->>'how_to_get', '')";
const scope = ` FROM agent_connections ac JOIN projects p ON p.id=ac.project_id JOIN agents a ON a.id=ac.agent_id AND a.org_id=p.org_id JOIN environments e ON e.project_id=p.id AND (NOT e.is_production OR ac.production) WHERE p.kind='cloud' AND a.state='active' AND a.expires_at>now()`;
export async function connections(
  c: Ctx,
  tx: Queryable,
  agent: Row,
  action: string,
  b: Row,
) {
  const audit = (target: string) =>
    tx.exec(
      "INSERT INTO agent_events(agent_id,action,target) VALUES($1,$2,$3)",
      [agent.id, action, target],
    );
  if (action === "connections") {
    const projects = await tx.query(
      "SELECT ac.id,p.name,ac.production,ac.create_env,ac.runtime FROM agent_connections ac JOIN projects p ON p.id=ac.project_id WHERE ac.agent_id=$1 AND p.org_id=$2 AND p.kind='cloud'",
      [agent.id, agent.org_id],
    );
    const environments = await tx.query(
      "SELECT ac.id connection,e.id,e.name,e.is_production" +
        scope +
        " AND a.id=$1",
      [agent.id],
    );
    return c.json({ projects, environments });
  }
  if (action === "environment") {
    if (
      !id(b.connection) ||
      typeof b.name !== "string" ||
      !/^[-a-zA-Z0-9_]{1,64}$/.test(b.name)
    )
      return invalid(c);
    const production =
      b.production === true || /^(prod|production)$/i.test(b.name);
    const row = await tx.one(
      `INSERT INTO environments(project_id,name,is_production) SELECT p.id,$3,$4 FROM agent_connections ac JOIN projects p ON p.id=ac.project_id WHERE ac.id=$1 AND ac.agent_id=$2 AND ac.create_env AND (ac.production OR NOT $4) AND p.org_id=$5 AND p.kind='cloud' ON CONFLICT DO NOTHING RETURNING id,name,is_production`,
      [b.connection, agent.id, b.name, production, agent.org_id],
    );
    if (!row)
      return fail(
        c,
        409,
        "unavailable",
        "Environment exists or creation is not allowed",
      );
    await audit(row.id);
    return c.json(row, 201);
  }
  if (!id(b.environment)) return invalid(c);
  const env = b.environment;
  const conn = await tx.one(
    "SELECT ac.*" + scope + " AND a.id=$1 AND e.id=$2",
    [agent.id, env],
  );
  if (!conn) return denied(c);
  if (action === "placeholders") {
    if (
      !Array.isArray(b.keys) ||
      !b.keys.length ||
      b.keys.length > 100 ||
      !b.keys.every(
        (k: Row) =>
          typeof k?.name === "string" &&
          (k.optional === undefined || typeof k.optional === "boolean") &&
          /^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(k.name) &&
          typeof (k.description ?? "") === "string" &&
          (k.description ?? "").length <= 240 &&
          (k.how_to_get === undefined ||
            (typeof k.how_to_get === "string" && k.how_to_get.length <= 480)),
      )
    )
      return fail(c, 400, "invalid", 'Send 1–100 keys as objects, for example {"name":"DATABASE_URL"}. Names must be environment variable identifiers. Optional fields are description (240 characters), how_to_get (480 characters), and optional (boolean).');
    const recipient =
      conn.runtime && typeof b.recipient === "string"
        ? Buffer.from(b.recipient, "base64")
        : null;
    if (recipient && recipient.length !== 32) return invalid(c);
    for (const k of b.keys)
      await tx.exec(
        `INSERT INTO agent_placeholders AS h
           (connection_id,environment_id,key_name,description,recipient,optional,how_to_get)
         VALUES($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT(connection_id,environment_id,key_name) DO UPDATE SET
           optional=excluded.optional,
           description=coalesce(nullif(excluded.description,''),h.description),
           how_to_get=coalesce(nullif(excluded.how_to_get,''),h.how_to_get),
           recipient=coalesce(excluded.recipient,h.recipient),
           id=CASE WHEN excluded.recipient IS NOT NULL AND h.recipient IS DISTINCT FROM excluded.recipient
                   THEN gen_random_uuid() ELSE h.id END,
           sealed_value=CASE WHEN excluded.recipient IS NOT NULL AND h.recipient IS DISTINCT FROM excluded.recipient
                             THEN NULL ELSE h.sealed_value END,
           version_id=CASE WHEN excluded.recipient IS NOT NULL AND h.recipient IS DISTINCT FROM excluded.recipient
                           THEN NULL ELSE h.version_id END`,
        [conn.id, env, k.name, k.description?.trim() ?? "", recipient, k.optional ?? false, k.how_to_get?.trim() ?? ""],
      );
    await audit(env);
  }
  const rows = await tx.query(
    `SELECT h.key_name name,${optionalField} AS optional,h.description,${guideField} AS how_to_get,
            s.id IS NOT NULL filled,h.sealed_value,h.recipient,
            h.version_id=s.current_version_id current_version,
            v.created_at last_set_at,v.created_by last_set_by,s.rotated_at last_rotated_at,
            CASE WHEN s.rotate_enabled THEN s.rotate_interval_days END rotation_interval_days
       FROM agent_placeholders h
       LEFT JOIN secrets s ON s.environment_id=h.environment_id AND s.key_name=h.key_name AND s.deleted_at IS NULL
       LEFT JOIN secret_versions v ON v.id=s.current_version_id
       WHERE h.connection_id=$1 AND h.environment_id=$2 ORDER BY h.key_name`,
    [conn.id, env],
  );
  const keys = rows.map((r) => ({
    name: r.name,
    optional: r.optional,
    filled: r.filled,
    description: r.description,
    how_to_get: r.how_to_get,
    metadata: r.filled ? {
      last_set_at: r.last_set_at,
      last_set_by: r.last_set_by,
      last_rotated_at: r.last_rotated_at,
      rotation_interval_days: r.rotation_interval_days,
    } : null,
    runnable: !!(
      conn.runtime &&
      r.current_version &&
      r.sealed_value &&
      r.recipient?.toString("base64") === b.recipient
    ),
  }));
  if (action === "runtime") {
    if (!conn.runtime || !keys.length || keys.some((k) => !k.optional && !k.runnable))
      return denied(c);
    await audit(env);
    return c.json({
      boxes: rows.filter((_, i) => keys[i].runnable).map((r) => ({
        name: r.name,
        box: r.sealed_value.toString("base64"),
      })),
    });
  }
  return c.json({
    keys,
    ready: keys.length > 0 && keys.every((k) => k.optional || k.filled),
    runtime_allowed: conn.runtime,
    runtime_ready: conn.runtime && keys.length > 0 && keys.every((k) => k.optional || k.runnable),
    missing_required: keys.filter((k) => !k.optional && !k.filled).map((k) => k.name),
    blocked_required: keys.filter((k) => !k.optional && !k.runnable).map((k) => k.name),
    inventory: keys.length ? "agent_requests" : "no_requests_declared",
  });
}

export async function pending(c: Ctx) {
  const env = param(c, "id"),
    user = c.get("userId"),
    deps = c.env.deps;
  if (!id(env) || !user || c.get("userPermission")) return denied(c);
  try {
    await allow(deps.db, user, env, "write");
  } catch {
    return denied(c);
  }
  const rows = await deps.db.query(
    `SELECT h.id,h.key_name,h.description,${guideField} AS how_to_get,${optionalField} AS optional,a.name agent,ac.runtime AND h.recipient IS NOT NULL runtime,s.id IS NOT NULL filled,
 coalesce(h.version_id=s.current_version_id AND h.sealed_value IS NOT NULL,false) authorized
 FROM agent_placeholders h JOIN agent_connections ac ON ac.id=h.connection_id JOIN agents a ON a.id=ac.agent_id JOIN environments e ON e.id=h.environment_id AND e.project_id=ac.project_id JOIN projects p ON p.id=e.project_id AND p.org_id=a.org_id
 LEFT JOIN secrets s ON s.environment_id=h.environment_id AND s.key_name=h.key_name AND s.deleted_at IS NULL
 WHERE e.id=$1 AND a.state='active' AND a.expires_at>now() AND (NOT e.is_production OR ac.production) ORDER BY optional,h.created_at`,
    [env],
  );
  return c.json(rows);
}

export async function fill(c: Ctx) {
  const env = param(c, "id"),
    user = c.get("userId"),
    deps = c.env.deps;
  const b = await c.req.json().catch(() => null);
  if (!id(env) || !id(b?.id) || !user || c.get("userPermission"))
    return denied(c);
  try {
    await allow(deps.db, user, env, "manage");
    if (b.dismiss === true) {
      await deps.db.exec(
        "DELETE FROM agent_placeholders WHERE id=$1 AND environment_id=$2",
        [b.id, env],
      );
      return c.json({ ok: true });
    }
    const cipher = await cipherFor(
      deps,
      whoOf(c),
      { kind: "environment", id: env },
      true,
    );
    return await deps.db.transaction(async (tx) => {
      const h = await tx.one(
        `SELECT h.*,a.id agent,ac.runtime,e.encryption,e.key_version FROM agent_placeholders h JOIN agent_connections ac ON ac.id=h.connection_id JOIN agents a ON a.id=ac.agent_id JOIN environments e ON e.id=h.environment_id AND e.project_id=ac.project_id JOIN projects p ON p.id=e.project_id AND p.org_id=a.org_id WHERE h.id=$1 AND e.id=$2 AND a.state='active' AND a.expires_at>now() AND (NOT e.is_production OR ac.production) FOR UPDATE OF a,ac,e,h`,
        [b.id, env],
      );
      if (
        !h ||
        cipher.mark !==
          markOf({ encryption: h.encryption, key_version: h.key_version })
      )
        return denied(c);
      await allow(tx, user, env, "manage");
      const current = await tx.one(
        "SELECT v.ciphertext FROM secrets s JOIN secret_versions v ON v.id=s.current_version_id WHERE s.environment_id=$1 AND s.key_name=$2 AND s.deleted_at IS NULL",
        [env, h.key_name],
      );
      if (!!current !== (b.existing === true))
        return fail(c, 409, "changed", "Refresh secrets and try again");
      if (b.runtime === true && (!h.recipient || !h.runtime)) return denied(c);
      const value = current
        ? await cipher.open(current.ciphertext, secretBound(env, h.key_name))
        : b.value;
      if (
        typeof value !== "string" ||
        !value ||
        checkSecretMap({ [h.key_name]: value })
      )
        return invalid(c);
      if (!current) {
        await tx.exec(
          "UPDATE environments SET revision=revision+1 WHERE id=$1",
          [env],
        );
        await writeVersion(tx, cipher, user, env, h.key_name, value);
      }
      // Never infer consent for an existing value or a replacement session.
      const autoApprove = !current && b.runtime === "default" && h.runtime && h.recipient &&
        (await tx.one("SELECT (to_jsonb(u)->>'auto_approve_agent_tasks')::boolean AS auto_approve_agent_tasks FROM users u WHERE id=$1", [user]))?.auto_approve_agent_tasks;
      const box =
        b.runtime === true || autoApprove
          ? Buffer.from(
              await seal(
                h.recipient,
                new TextEncoder().encode(value),
                secretBound(env, h.key_name),
              ),
            )
          : null;
      await tx.exec(
        "UPDATE agent_placeholders SET sealed_value=$2,version_id=(SELECT current_version_id FROM secrets WHERE environment_id=$3 AND key_name=$4) WHERE id=$1",
        [h.id, box, env, h.key_name],
      );
      await tx.exec(
        "INSERT INTO agent_events(agent_id,actor_id,action,target) VALUES($1,$2,$3,$4)",
        [
          h.agent,
          user,
          box ? "runtime_authorized" : "filled",
          env + "/" + h.key_name,
        ],
      );
      return c.json({ ok: true });
    });
  } catch {
    return fail(c, 409, "unavailable", "Unlock the environment and retry");
  }
}
