import { agentInstructions } from "./agent-instructions";
import { connections, optionalField } from "./connections";
import { agentProxy, agentProxyRoutes } from "./proxy";
import { agentMint } from "./minted";
import { canRotate } from "../services/rotation";
import { createHmac } from "node:crypto";
import { aesCipher, hashToken, randomToken } from "../crypto";
import { concat, deriveKey, isPostQuantumBox, isPostQuantumKey, publicKeyOf, seal, open } from "../envelope";
import { fail, whoOf, throttled, param, type Ctx } from "../http";
import { agentBound, cipherFor, classicBoxMade, openDataKey, postQuantumOn, secretBound } from "../services/keys";
import { writeVersion, checkSecretMap, randomSecret, replacementLength } from "../services/secrets";
import type { Queryable } from "../db";
import { validAccessMinutes } from "../services/access";
import { agentLimit, allowNewAgent, Refusal } from "../services/billing";

const permissions = [
  "discover",
  "read",
  "use",
  "create",
  "update",
  "delete",
  "activity",
];
// The agent key is a random secret, so both halves of its private key can be derived from it.
const privateKey = (key: string) => concat(deriveKey(key, "envi/agent/v2"), deriveKey(key, "envi/agent/v1"));
const uuid = (s: unknown) =>
  typeof s === "string" &&
  /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(s);
const label = (s: unknown) =>
  typeof s === "string" && s.trim() && s.length <= 80;
const denied = (c: Ctx) => fail(c, 403, "forbidden", "Access denied");
const invalid = (c: Ctx) =>
  fail(c, 400, "invalid", "Check the action and scope");
const event = (
  tx: Queryable,
  id: string,
  action: string,
  target: string,
  user: string | null = null,
) =>
  tx.exec(
    "INSERT INTO agent_events(agent_id,action,target,actor_id) VALUES($1,$2,$3,$4)",
    [id, action, target, user],
  );
const adminOrgs =
  "SELECT org_id FROM memberships WHERE user_id=$1 AND role IN ('owner','admin')";
export async function dashboard(c: Ctx) {
  c.header("Cache-Control", "no-store");
  if (c.get("userPermission")) return denied(c);
  // A single statement keeps permissions and pending decisions on the same snapshot.
  const dashboard = await c.env.deps.db.one(
    `WITH managed AS (${adminOrgs}),
          owned AS (SELECT id FROM agents WHERE org_id IN (SELECT org_id FROM managed))
    SELECT
      COALESCE((SELECT json_agg(entry) FROM (
        SELECT id,name FROM organizations WHERE id IN (SELECT org_id FROM managed)
      ) entry), '[]') AS orgs,
      COALESCE((SELECT json_agg(entry) FROM (
        SELECT id,org_id,name,state,NULLIF(expires_at,'infinity') AS expires_at,last_used_at,
            CASE WHEN state='active' AND expires_at<=statement_timestamp() THEN 'expired' ELSE state END AS access_status
       FROM agents WHERE org_id IN (SELECT org_id FROM managed) ORDER BY name
      ) entry), '[]') AS agents,
      COALESCE((SELECT json_agg(entry) FROM (
        SELECT s.id,s.agent_id,s.started_at,s.seen_at FROM agent_sessions s JOIN agents a ON a.id=s.agent_id
        WHERE a.id IN (SELECT id FROM owned) AND a.state='active' AND a.expires_at>now()
          AND s.ended_at IS NULL AND s.seen_at>now()-interval '60 seconds' ORDER BY s.seen_at DESC
      ) entry), '[]') AS sessions,
      COALESCE((SELECT json_agg(entry) FROM (
        SELECT * FROM agent_roles WHERE org_id IN (SELECT org_id FROM managed)
      ) entry), '[]') AS roles,
      COALESCE((SELECT json_agg(entry) FROM (
        SELECT e.id,e.project_id,e.name,e.is_production,p.name project,p.org_id FROM environments e JOIN projects p ON p.id=e.project_id WHERE p.kind='cloud' AND p.org_id IN (SELECT org_id FROM managed) ORDER BY p.name,e.name
      ) entry), '[]') AS environments,
      COALESCE((SELECT json_agg(entry) FROM (
        SELECT id,agent_id,environment_id,secret_name,role_id,repository,approval FROM agent_grants WHERE agent_id IN (SELECT id FROM owned)
      ) entry), '[]') AS grants,
      COALESCE((SELECT json_agg(entry) FROM (
        SELECT id,agent_id,grant_id,action,reason,expires_at,environment_id,capability,resource FROM agent_requests WHERE agent_id IN (SELECT id FROM agents WHERE id IN (SELECT id FROM owned) AND state='active' AND expires_at>now()) AND status='pending' AND expires_at>now()
          AND (session_id IS NULL OR EXISTS (SELECT 1 FROM agent_sessions s WHERE s.id=session_id AND s.ended_at IS NULL AND s.seen_at>now()-interval '60 seconds'))
      ) entry), '[]') AS requests,
      COALESCE((SELECT json_agg(entry) FROM (
        SELECT * FROM agent_events WHERE agent_id IN (SELECT id FROM owned) ORDER BY created_at DESC LIMIT 100
      ) entry), '[]') AS events,
      COALESCE((SELECT json_agg(entry) FROM (
        SELECT id,name,org_id FROM projects WHERE org_id IN (SELECT org_id FROM managed) AND kind='cloud'
      ) entry), '[]') AS projects,
      COALESCE((SELECT json_agg(entry) FROM (
        SELECT ac.*, pending.pending_env, pending.missing
          FROM agent_connections ac
          CROSS JOIN LATERAL (
            SELECT (array_agg(h.environment_id ORDER BY ${optionalField}, (s.id IS NULL) DESC, h.created_at))[1] AS pending_env,
                   count(*) FILTER (WHERE s.id IS NULL AND NOT ${optionalField})::int AS missing
              FROM agent_placeholders h
              JOIN environments e ON e.id=h.environment_id AND e.project_id=ac.project_id
              LEFT JOIN secrets s ON s.environment_id=h.environment_id AND s.key_name=h.key_name AND s.deleted_at IS NULL
             WHERE h.connection_id=ac.id AND (ac.production OR NOT e.is_production)
               AND (s.id IS NULL OR (ac.runtime AND h.recipient IS NOT NULL AND h.version_id IS DISTINCT FROM s.current_version_id))
          ) pending
         WHERE ac.agent_id IN (SELECT id FROM owned)
      ) entry), '[]') AS connections`,
    [c.get("userId")],
  );
  // Each org carries its agent usage so the dashboard can show the free
  // plan's counter; agent_limit is null when agents are unlimited.
  const orgs = await Promise.all(
    (dashboard!.orgs as { id: string; name: string }[]).map(async (org) => ({
      ...org,
      agent_limit: await agentLimit(c.env.deps, org.id),
      agents_used: (dashboard!.agents as { org_id: string; state: string }[]).filter(
        (a) => a.org_id === org.id && a.state !== "revoked",
      ).length,
    })),
  );
  return c.json({
    ...dashboard,
    orgs,
    endpoints: c.env.deps.config.agentEndpoints ?? [],
    permissions,
  });
}

export async function manage(c: Ctx) {
  c.header("Cache-Control", "no-store");
  const deps = c.env.deps,
    user = c.get("userId");
  const b = await c.req.json().catch(() => null);
  if (
    !uuid(b?.org) ||
    c.get("userPermission") ||
    !(await deps.db.one(`SELECT 1 WHERE $2::uuid IN (${adminOrgs})`, [
      user,
      b.org,
    ]))
  )
    return denied(c);
  if (await throttled(c, "agent-admin:" + user, 120, 60))
    return fail(c, 429, "limited", "Try again later");
  try {
    return await deps.db.transaction(async (tx) => {
      const { org, action, name } = b;
      if (action === "remove_role" && uuid(b.role)) {
        const role = await tx.one(
          "SELECT id FROM agent_roles WHERE id=$1 AND org_id=$2 FOR UPDATE",
          [b.role, org],
        );
        if (!role) return denied(c);
        if (
          await tx.one("SELECT 1 FROM agent_grants WHERE role_id=$1", [b.role])
        )
          return fail(
            c,
            409,
            "role_assigned",
            "Remove this role’s grants first",
          );
        await tx.exec("DELETE FROM agent_roles WHERE id=$1", [b.role]);
        return c.json({ ok: true });
      }
      if (action === "role") {
        if (
          !label(name) ||
          !Array.isArray(b.permissions) ||
          !b.permissions.length ||
          !b.permissions.every((v: string) => permissions.includes(v))
        )
          return invalid(c);
        if (b.role) {
          if (!uuid(b.role)) return invalid(c);
          const current = await tx.one(
            "SELECT * FROM agent_roles WHERE id=$1 AND org_id=$2 FOR UPDATE",
            [b.role, org],
          );
          if (!current) return denied(c);
          const assigned = await tx.query(
            "SELECT DISTINCT agent_id FROM agent_grants WHERE role_id=$1",
            [b.role],
          );
          if (
            assigned.length &&
            b.permissions.some((p: string) => !current.permissions.includes(p))
          )
            return fail(
              c,
              409,
              "role_assigned",
              "Create a new role to expand assigned permissions. Confirm each new grant separately.",
            );
          await tx.exec(
            "UPDATE agent_roles SET name=$2,permissions=$3 WHERE id=$1",
            [b.role, name, b.permissions],
          );
          await tx.exec(
            "DELETE FROM agent_requests WHERE grant_id IN (SELECT id FROM agent_grants WHERE role_id=$1)",
            [b.role],
          );
          for (const a of assigned)
            await event(tx, a.agent_id, "role_updated", name, user);
          return c.json({ id: b.role });
        }
        const role = await tx.one(
          "INSERT INTO agent_roles(org_id,name,permissions) VALUES($1,$2,$3) RETURNING *",
          [org, name, b.permissions],
        );
        return c.json(role, 201);
      }
      if (action === "create" || action === "rotate") {
        const key = "envi_agent_" + randomToken();
        const days = b.days;
        if (days !== undefined && days !== "never" && (!Number.isInteger(days) || days < 1 || days > 365)) return invalid(c);
        if (b.expires_in_minutes !== undefined && !validAccessMinutes(b.expires_in_minutes)) return invalid(c);
        const minutes = b.expires_in_minutes !== undefined ? b.expires_in_minutes : typeof days === "number" ? days * 1440 : null;
        const args = [
          org,
          await hashToken(key),
          Buffer.from(publicKeyOf((await postQuantumOn(tx)) ? privateKey(key) : privateKey(key).subarray(32))),
          minutes,
        ];
        let row;
        if (action === "create") {
          if (!label(name)) return invalid(c);
          const projects = b.projects === undefined ? [] : b.projects;
          if (!Array.isArray(projects) || projects.some((p) =>
            !uuid(p?.project) || ["production", "runtime", "create_env"].some(
              (flag) => p[flag] !== undefined && typeof p[flag] !== "boolean",
            )
          )) return invalid(c);
          if (projects.length) {
            // Validate the entire selection before writing anything. Duplicate
            // IDs, local projects and projects outside this workspace fail closed.
            const allowed = await tx.query(
              "SELECT id FROM projects WHERE org_id=$1 AND kind='cloud' AND id=ANY($2::uuid[]) FOR SHARE",
              [org, projects.map((p) => p.project)],
            );
            if (allowed.length !== projects.length) return invalid(c);
          }
          // The free plan's agent limit, checked inside this transaction so
          // concurrent creates cannot both pass at the limit. A refusal
          // throws, rolling the transaction back: nothing is stored.
          await allowNewAgent(deps, org, tx);
          row = await tx.one(
            "INSERT INTO agents(org_id,key_hash,public_key,expires_at,name) VALUES($1,$2,$3,COALESCE(statement_timestamp()+make_interval(mins => $4::integer),'infinity'::timestamptz),$5) RETURNING id",
            [...args, name],
          );
          for (const project of projects) {
            await tx.exec(
              "INSERT INTO agent_connections(agent_id,project_id,production,create_env,runtime) VALUES($1,$2,$3,$4,$5)",
              [row!.id, project.project, project.production === true, project.create_env === true, project.runtime === true],
            );
            await event(tx, row!.id, "connect", project.project, user);
          }
        } else {
          if (!uuid(b.agent)) return invalid(c);
          row = await tx.one(
            "UPDATE agents SET key_hash=$2,public_key=$3,expires_at=CASE WHEN $6::boolean THEN COALESCE(statement_timestamp()+make_interval(mins => $4::integer),'infinity'::timestamptz) ELSE expires_at END WHERE org_id=$1 AND id=$5 AND state!='revoked' RETURNING id",
            [...args, b.agent, b.expires_in_minutes !== undefined || days !== undefined],
          );
          if (!row) return denied(c);
          await tx.exec("UPDATE agent_sessions SET ended_at=now() WHERE agent_id=$1 AND ended_at IS NULL",[b.agent]);
          await tx.exec("DELETE FROM agent_connections WHERE agent_id=$1", [
            row.id,
          ]);
          await tx.exec("DELETE FROM agent_grants WHERE agent_id=$1", [row.id]);
          await tx.exec("DELETE FROM agent_requests WHERE agent_id=$1", [
            row.id,
          ]);
        }
        await event(tx, row!.id, action, "identity", user);
        return c.json({ id: row!.id, key }, 201);
      }
      if (!uuid(b.agent)) return invalid(c);
      const agent = await tx.one(
        "SELECT * FROM agents WHERE org_id=$1 AND id=$2 AND (state!='revoked' OR $3 IN ('edit_agent','delete_agent')) FOR UPDATE",
        [org, b.agent, action],
      );
      if (!agent) return denied(c);
      const id = agent.id;
      let target = "identity";
      if (action === "end_session" && uuid(b.session)) {
        const ended=await tx.one("UPDATE agent_sessions SET ended_at=now() WHERE id=$1 AND agent_id=$2 AND ended_at IS NULL RETURNING id",[b.session,id]);
        if (!ended) return invalid(c);
        await expireDecisions(tx,ended.id);
        target=ended.id;
      } else if (action === "edit_agent") {
        if (!label(name)) return invalid(c);
        if (b.expires_in_minutes === undefined) {
          await tx.exec("UPDATE agents SET name=$2 WHERE id=$1", [id, name]);
        } else {
          if (agent.state === "revoked" || !validAccessMinutes(b.expires_in_minutes)) return invalid(c);
          await tx.exec(
            "UPDATE agents SET name=$2,expires_at=COALESCE(statement_timestamp()+make_interval(mins => $3::integer),'infinity'::timestamptz) WHERE id=$1",
            [id, name, b.expires_in_minutes],
          );
        }
      } else if (action === "delete_agent") {
        await tx.exec("DELETE FROM agents WHERE id=$1", [id]);
        return c.json({ ok: true });
      } else if (action === "edit_connection" && uuid(b.connection)) {
        const { production, create_env, runtime } = b;
        if ([production, create_env, runtime].some((flag) => typeof flag !== "boolean"))
          return invalid(c);
        const connection = await tx.one(
          "UPDATE agent_connections SET production=$3,create_env=$4,runtime=$5 WHERE id=$1 AND agent_id=$2 RETURNING project_id",
          [b.connection, id, production, create_env, runtime],
        );
        if (!connection) return denied(c);
        for (const table of ["agent_task_requests","agent_proxy_requests","agent_mint_requests"]) {
          await tx.exec(`UPDATE ${table} r SET status='expired' FROM environments e
            WHERE r.connection_id=$1 AND e.id=r.environment_id AND r.status IN ('pending','approved_once')
            AND ((e.is_production AND NOT $2) OR $3)`, [b.connection,production,table==="agent_task_requests" && !runtime]);
        }
        if (!production) await tx.exec("DELETE FROM agent_requests WHERE connection_id=$1 AND environment_id IN (SELECT id FROM environments WHERE is_production)",[b.connection]);
        if (!runtime) await tx.exec("DELETE FROM agent_task_approvals WHERE connection_id=$1",[b.connection]);
        if (!production || !runtime) {
          // Keep the request and session recipient. Require fresh approval
          // for values that go out of scope and are later allowed again.
          await tx.exec(
            `UPDATE agent_placeholders h SET sealed_value=NULL,version_id=NULL
             FROM environments e WHERE h.connection_id=$1 AND e.id=h.environment_id
             AND (NOT $2::boolean OR (e.is_production AND NOT $3::boolean))
             AND (h.sealed_value IS NOT NULL OR h.version_id IS NOT NULL)`,
            [b.connection, runtime, production],
          );
        }
        target = connection.project_id;
      } else if (action === "connect" && uuid(b.project)) {
        if (
          !(await tx.exec(
            "INSERT INTO agent_connections(agent_id,project_id,production,create_env,runtime) SELECT $1,id,$3,$4,$5 FROM projects WHERE id=$2 AND org_id=$6 AND kind='cloud' ON CONFLICT DO NOTHING",
            [
              id,
              b.project,
              b.production === true,
              b.create_env === true,
              b.runtime === true,
              org,
            ],
          ))
        )
          return invalid(c);
        target = b.project;
      } else if (action === "disconnect" && uuid(b.connection)) {
        if (
          !(await tx.exec(
            "DELETE FROM agent_connections WHERE agent_id=$1 AND id=$2",
            [id, b.connection],
          ))
        )
          return denied(c);
        target = b.connection;
      } else if (["resume", "suspend", "revoke"].includes(action)) {
        const state =
          action === "resume"
            ? "active"
            : action === "suspend"
              ? "suspended"
              : "revoked";
        await tx.exec(
          "UPDATE agents SET state=$2,key_hash=CASE WHEN $2='revoked' THEN NULL ELSE key_hash END WHERE id=$1",
          [id, state],
        );
        if (state !== "active") {
          await tx.exec("UPDATE agent_sessions SET ended_at=now() WHERE agent_id=$1 AND ended_at IS NULL",[id]);
          await tx.exec("DELETE FROM agent_requests WHERE agent_id=$1", [id]);
          for (const table of ["agent_task_requests","agent_proxy_requests","agent_mint_requests"])
            await tx.exec(`UPDATE ${table} SET status='expired' WHERE connection_id IN
              (SELECT id FROM agent_connections WHERE agent_id=$1) AND status IN ('pending','approved_once')`,[id]);
        }
        if (state === "revoked") {
          await tx.exec("DELETE FROM agent_connections WHERE agent_id=$1", [
            id,
          ]);
          await tx.exec("DELETE FROM agent_grants WHERE agent_id=$1", [id]);
        }
      } else if (action === "grant") {
        const { env, role, secret, repository = "" } = b;
        if (
          !uuid(env) ||
          !uuid(role) ||
          typeof secret !== "string" ||
          checkSecretMap({ [secret]: "" }) ||
          typeof repository !== "string" ||
          (repository &&
            !deps.config.agentEndpoints?.includes(repository) &&
            !/^[\w.-]+\/[\w.-]+$/.test(repository)) ||
          repository.split("/").some((v) => v === "." || v === "..")
        )
          return invalid(c);
        const r = await tx.one(
          "SELECT * FROM agent_roles WHERE org_id=$1 AND id=$2 FOR SHARE",
          [org, role],
        );
        const e = await tx.one(
          "SELECT e.* FROM environments e JOIN projects p ON p.id=e.project_id WHERE p.org_id=$1 AND p.kind='cloud' AND e.id=$2",
          [org, env],
        );
        if (
          !r ||
          !e ||
          (e.is_production && b.production !== true) ||
          (r.permissions.includes("use") && !repository) ||
          (r.permissions.includes("read") && b.reveal !== true)
        )
          return invalid(c);
        const scope = { kind: "environment" as const, id: env };
        const cipher = await cipherFor(
          deps,
          whoOf(c),
          scope,
          r.permissions.includes("create"),
        );
        const version = Number(cipher.mark.split(":")[1] || 0);
        if (version && !isPostQuantumKey(agent.public_key)) await classicBoxMade(tx, scope);
        const box = version
          ? Buffer.from(
              await seal(
                agent.public_key,
                await openDataKey(deps, whoOf(c), scope, version),
                agentBound(id, env, version),
              ),
            )
          : null;
        await tx.exec(
          "DELETE FROM agent_grants WHERE agent_id=$1 AND environment_id=$2 AND secret_name=$3",
          [id, env, secret],
        );
        await tx.exec(
          "INSERT INTO agent_grants(agent_id,environment_id,role_id,secret_name,repository,approval,envelope,key_version) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
          [
            id,
            env,
            role,
            secret,
            repository,
            b.approval === true,
            box,
            version,
          ],
        );
        target = env + "/" + secret + " " + r.name;
      } else if (action === "ungrant" && uuid(b.grant)) {
        if (
          !(await tx.exec(
            "DELETE FROM agent_grants WHERE agent_id=$1 AND id=$2",
            [id, b.grant],
          ))
        )
          return denied(c);
        target = b.grant;
      } else if (["approve", "deny"].includes(action) && uuid(b.request)) {
        const pending = await tx.one(`SELECT r.* FROM agent_requests r JOIN agents a ON a.id=r.agent_id
          WHERE r.id=$1 AND r.agent_id=$2 AND r.status='pending' AND r.expires_at>now()
            AND a.state='active' AND a.expires_at>now()
            AND (r.session_id IS NULL OR EXISTS (SELECT 1 FROM agent_sessions s WHERE s.id=r.session_id AND s.ended_at IS NULL AND s.seen_at>now()-interval '60 seconds'))
            AND ($3::uuid IS NULL OR EXISTS (SELECT 1 FROM environments e WHERE e.project_id=$3
              AND e.id=COALESCE(r.environment_id,(SELECT environment_id FROM agent_grants WHERE id=r.grant_id))))
          FOR UPDATE OF r`,[b.request,id,b.project ?? null]);
        if (!pending) return invalid(c);
        if (pending.action==="deploy" && action==="approve") {
          const queued=await tx.one(`UPDATE vercel_environments ve SET needs_redeploy=true,checked_at=NULL
            FROM environments e JOIN agent_connections ac ON ac.project_id=e.project_id
            JOIN vercel_projects vp ON vp.project_id=e.project_id
            JOIN vercel_installations vi ON vi.id=vp.installation_id
            WHERE ve.id=$1 AND ve.environment_id=$2 AND e.id=ve.environment_id AND ve.project_id=e.project_id
              AND ac.id=$3 AND ac.agent_id=$4 AND vi.org_id=$5 AND ve.target=$6 AND ve.target!='development'
              AND (NOT e.is_production OR ac.production) AND (ve.target!='production' OR (ac.production AND e.is_production))
              AND ve.enabled AND ve.redeploy AND ve.error IS NULL RETURNING ve.id`,
            [pending.mapping_id,pending.environment_id,pending.connection_id,id,org,pending.resource]);
          if (!queued) return fail(c,409,"changed","Deployment settings changed. Review the integration.");
          await event(tx,id,"redeploy_queued",pending.environment_id+"/"+pending.resource,user);
        }
        if (
          !(await tx.exec(
            "UPDATE agent_requests SET status=$3 WHERE agent_id=$1 AND id=$2 AND status='pending' AND expires_at>now() AND EXISTS(SELECT 1 FROM agents WHERE id=$1 AND state='active' AND expires_at>now()) AND ($4::uuid IS NULL OR environment_id IN (SELECT id FROM environments WHERE project_id=$4) OR grant_id IN (SELECT g.id FROM agent_grants g JOIN environments e ON e.id=g.environment_id WHERE g.agent_id=$1 AND e.project_id=$4))",
            [id, b.request, action === "approve" ? "approved" : "denied", b.project ?? null],
          ))
        )
          return invalid(c);
        target = b.request;
      } else return invalid(c);
      await event(tx, id, action, target, user);
      return c.json({ ok: true });
    });
  } catch (error) {
    if (error instanceof Refusal) return c.json(error, 402);
    return fail(
      c,
      409,
      "conflict",
      "Check for a duplicate name or unlock the environment before granting access",
    );
  }
}

// Return only known workflow states. Provider responses and credentials never reach the caller.
async function workflow(
  repository: string,
  value: string,
  endpoints: string[],
) {
  const custom = repository.startsWith("https://");
  if (custom && !endpoints.includes(repository))
    throw Error("Endpoint disabled");
  const res = await fetch(
    custom
      ? repository
      : "https://api.github.com/repos/" +
          repository +
          "/actions/runs?per_page=1",
    {
      headers: {
        Authorization: "Bearer " + value,
        "User-Agent": "Envi-Agents",
      },
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    },
  );
  if (custom) {
    await res.body?.cancel();
    return { status: res.ok ? "success" : "failure" };
  }
  if (!res.ok || !res.body) throw Error();
  const reader = res.body.getReader();
  const chunks: Buffer[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 262144) {
      await reader.cancel();
      throw Error();
    }
    chunks.push(Buffer.from(value));
  }
  const run = JSON.parse(Buffer.concat(chunks).toString()).workflow_runs?.[0];
  const status = run?.conclusion || run?.status;
  return {
    status: [
      "success",
      "failure",
      "cancelled",
      "skipped",
      "queued",
      "in_progress",
      "waiting",
      "pending",
      "timed_out",
      "neutral",
      "action_required",
    ].includes(status)
      ? status
      : "unknown",
  };
}

async function expireDecisions(tx: Queryable, session: string) {
  await tx.exec("UPDATE agent_requests SET status='expired' WHERE session_id=$1 AND status IN ('approved','pending')",[session]);
  for (const table of ["agent_task_requests","agent_proxy_requests","agent_mint_requests"])
    await tx.exec(`UPDATE ${table} SET status='expired' WHERE session_id=$1 AND status IN ('pending','approved_once')`, [session]);
}

export async function invoke(c: Ctx) {
  c.header("Cache-Control", "no-store");
  const deps = c.env.deps,
    action = param(c, "action");
  const key = c.req
    .header("Authorization")
    ?.match(/^Bearer (envi_agent_[a-f0-9]{64})$/)?.[1];
  if (!key) return denied(c);
  const b = await c.req.json().catch(() => null);
  if (!b || typeof b !== "object") return invalid(c);
  const session = c.req.header("X-Envi-Session");
  if (session !== undefined && !uuid(session)) return invalid(c);
  const digest = await hashToken(key);
  async function authenticate(tx: Queryable) {
    const a = await tx.one(
      "UPDATE agents SET last_used_at=CASE WHEN $2 THEN last_used_at ELSE statement_timestamp() END WHERE key_hash=$1 AND state='active' AND expires_at>clock_timestamp() RETURNING id,name,org_id,NULLIF(expires_at,'infinity') AS expires_at",
      [digest, action === "heartbeat" || action === "session_end"]);
    if (!a || !session) return a;
    if (action === "whoami") {
      const created = await tx.one("INSERT INTO agent_sessions(id,agent_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING id",[session,a.id]);
      if (created) await event(tx,a.id,"session_started",session);
    }
    const ok = await tx.one(`UPDATE agent_sessions SET seen_at=now(),ended_at=CASE WHEN $3 THEN now() ELSE NULL END
      WHERE id=$1 AND agent_id=$2 AND ended_at IS NULL AND seen_at>now()-interval '60 seconds' RETURNING id`,
      [session,a.id,action==="session_end"]);
    if (!ok) return null;
    if (action==="session_end") {
      await expireDecisions(tx,session);
      await event(tx,a.id,"session_ended",session);
    }
    return a;
  }
  // External calls cannot hold the authentication transaction open.
  if (action === "proxy" || action === "mint" || action === "proxy_routes") {
    const a = await deps.db.transaction(authenticate);
    if (!a) return denied(c);
    if (await throttled(c, "agent:" + a.id, 100, 60))
      return fail(c, 429, "limited", "Try again later");
    return action === "proxy" ? agentProxy(c, a, b) : action === "proxy_routes" ? agentProxyRoutes(c, a, b) : agentMint(c, a, b);
  }
  try {
    return await deps.db.transaction(async (tx) => {
      const a = await authenticate(tx);
      if (!a) return denied(c);
      const id = a.id;
      if (session && (action === "heartbeat" || action === "session_end")) {
        if (await throttled(c, "session:" + session, 20, 60))
          return fail(c, 429, "limited", "Try again later");
        return c.json({ok:true});
      }
      if (await throttled(c, "agent:" + id, 100, 60))
        return fail(c, 429, "limited", "Try again later");

      if (session && action === "task_result" && uuid(b.environment) && typeof b.task === "string" && b.task.trim() && b.task.length <= 128 &&
          ["completed","failed"].includes(b.result)) {
        if (!await tx.one(`SELECT 1 FROM agent_connections ac JOIN environments e ON e.project_id=ac.project_id
          WHERE ac.agent_id=$1 AND ac.runtime AND e.id=$2 AND (NOT e.is_production OR ac.production)`,[id,b.environment])) return denied(c);
        await event(tx,id,"reported_"+b.result,b.environment+"/"+b.task+"/"+session);
        return c.json({ok:true});
      }
      if (
        [
          "connections",
          "environment",
          "placeholders",
          "readiness",
          "runtime",
          "egress_receipt",
        ].includes(action)
      )
        return connections(c, tx, a, action, b);
      const grants = await tx.query(
        `SELECT g.id,g.environment_id,g.secret_name,g.repository,g.approval,r.permissions,e.name environment,p.name project,p.id project_id FROM agent_grants g JOIN agent_roles r ON r.id=g.role_id JOIN environments e ON e.id=g.environment_id JOIN projects p ON p.id=e.project_id WHERE g.agent_id=$1 AND r.org_id=$2 AND p.org_id=$2 AND p.kind='cloud'`,
        [id, a.org_id],
      );
      if (action === "whoami" || action === "discover")
        return c.json({
          agent: a,
          ...(action === "whoami" ? {
            mcp: agentInstructions(b.mcp_revision),
            access: {
              named_grants: grants.length
                ? "Use envi_discover for grant IDs and permissions. envi_use needs a grant with use permission."
                : "No named grants assigned. envi_request can ask the owner to assign one.",
              project_tasks: "Project connections are separate from named grants. Choose an environment with envi_connections, then check envi_task list or preview for task availability.",
            },
          } : {}),
          grants: grants.map((g) => ({
            ...g,
            secret_name: g.permissions.includes("discover")
              ? g.secret_name
              : undefined,
          })),
        });
      if (action === "requests")
        return c.json({
          requests: await tx.query(
            "SELECT id,grant_id,action,status,expires_at,environment_id,capability,resource FROM agent_requests WHERE agent_id=$1 AND expires_at>now()",
            [id],
          ),
        });
      async function alertOwners(request: string) {
        const recipients = await tx.query(`SELECT DISTINCT u.email FROM users u JOIN memberships m ON m.user_id=u.id
          WHERE m.org_id=$1 AND m.role IN ('owner','admin') AND NOT EXISTS (
          SELECT 1 FROM agent_requests r WHERE r.agent_id=$2 AND r.id<>$3 AND r.status='pending' AND r.expires_at>now())`,[a!.org_id,id,request]);
        if (!recipients.length || await throttled(c,"agent-inbox:"+id,1,300)) return;
        const url=deps.config.webUrl.replace(/\/+$/,"")+"/dashboard/agents?scope=workspace&agent="+id+"&request="+request;
        deps.background(deps.mailer.sendMany(recipients.map(({email})=>({
          to:email, subject:"Envi · An agent request needs review",
          text:"Open your signed-in approval inbox to review this request. "+url,
          html:'<p>An agent request needs review.</p><a href="'+url.replaceAll("&","&amp;")+'">Review in Envi</a>'
        }))).catch(()=>0));
      }
      if (action === "workflows") {
        if (!uuid(b.environment)) return invalid(c);
        const connection = await tx.one(`SELECT ac.id,e.is_production FROM agent_connections ac
          JOIN environments e ON e.project_id=ac.project_id JOIN projects p ON p.id=e.project_id
          WHERE ac.agent_id=$1 AND e.id=$2 AND p.org_id=$3 AND p.kind='cloud'
          AND (NOT e.is_production OR ac.production)`,[id,b.environment,a.org_id]);
        if (!connection) return denied(c);
        const args=[connection.id,b.environment];
        const mint=await tx.query("SELECT provider,name,scope,max_ttl_seconds,allow_production FROM agent_mint_policies WHERE connection_id=$1 AND environment_id=$2",args);
        const proxy=await tx.query("SELECT secret_name,host,methods,path_prefix,allow_production FROM agent_proxy_policies WHERE connection_id=$1 AND environment_id=$2",args);
        const vercel=await tx.one("SELECT target FROM vercel_environments WHERE environment_id=$1 AND enabled AND redeploy AND error IS NULL AND target IN ('preview','production') AND (target!='production' OR $2)",[b.environment,connection.is_production]);
        return c.json({environment:b.environment,production:connection.is_production,mint,proxy,vercel:vercel??null});
      }
      if (action === "capability" || action === "deploy") {
        if (!uuid(b.environment) || !label(b.reason)) return invalid(c);
        const conn = await tx.one(`SELECT ac.id,e.is_production FROM agent_connections ac
          JOIN environments e ON e.project_id=ac.project_id JOIN projects p ON p.id=e.project_id
          WHERE ac.agent_id=$1 AND e.id=$2 AND p.org_id=$3 AND p.kind='cloud'
          AND (NOT e.is_production OR ac.production) FOR SHARE OF ac,e`,[id,b.environment,a.org_id]);
        if (!conn) return denied(c);
        let capability=b.capability, resource=b.resource, mapping=null;
        if (action==="deploy") {
          const ve=await tx.one(`SELECT id,target FROM vercel_environments WHERE environment_id=$1
            AND enabled AND redeploy AND error IS NULL AND target IN ('preview','production')
            AND (target!='production' OR $2) FOR SHARE`,[b.environment,conn.is_production]);
          if (!ve) return denied(c);
          capability="vercel.redeploy";
          resource=ve.target;
          mapping=ve.id;
        } else if (!["task.run","http.proxy","github.token","aws.session","secret.use"].includes(capability)
          || !label(resource)) return invalid(c);
        const existing=await tx.one(`SELECT id FROM agent_requests WHERE agent_id=$1 AND environment_id=$2
          AND capability=$3 AND resource=$4 AND status='pending' AND expires_at>now()`,[id,b.environment,capability,resource]);
        if (existing) return c.json({status:"pending",request:existing.id},202);
        const req=await tx.one(`INSERT INTO agent_requests(agent_id,connection_id,environment_id,action,capability,resource,reason,mapping_id)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,[id,conn.id,b.environment,action,capability,resource,b.reason,mapping]);
        await event(tx,id,"pending",b.environment+"/"+capability);
        await alertOwners(req!.id);
        return c.json({status:"pending",request:req!.id},202);
      }
      if (action === "request" && label(b.reason)) {
        const req = await tx.one(
          "INSERT INTO agent_requests(agent_id,action,reason) VALUES($1,'access',$2) RETURNING id",
          [id, b.reason],
        );
        await event(tx, id, "request", req!.id);
        await alertOwners(req!.id);
        return c.json(req, 202);
      }
      const grant = grants.find((g) => g.id === b.grant);
      const rotation = action === "rotation";
      const op = rotation ? b.operation : "";
      const permission = rotation ? (op === "generate" ? "create" : "update") : action;
      const length = b.length ?? 32;
      const days = b.interval_days;
      if (rotation && (!["status","generate","rotate","enable","disable"].includes(op)
        || (op === "enable" && (!Number.isInteger(days) || days < 1 || days > 3650))
        || (op !== "enable" && days !== undefined)
        || (op !== "generate" && b.length !== undefined)
        || !Number.isInteger(length) || length < 16 || length > 256)) return invalid(c);
      if (
        !grant ||
        !permissions.includes(permission) ||
        !grant.permissions.includes(permission)
      ) {
        await event(
          tx,
          id,
          "denied",
          permissions.includes(action) ? action : "unknown",
        );
        return denied(c);
      }
      const target = grant.id;
      if (action === "activity")
        return c.json({
          events: await tx.query(
            "SELECT action,created_at FROM agent_events WHERE agent_id=$1 AND target=$2 ORDER BY created_at DESC LIMIT 50",
            [id, target],
          ),
        });
      const env = grant.environment_id,
        name = grant.secret_name;
      const writing = action === "update" || action === "create";
      if (
        writing &&
        (typeof b.value !== "string" || checkSecretMap({ [name]: b.value }))
      )
        return invalid(c);
      const state = await tx.one(
        "SELECT e.encryption,e.key_version,g.envelope,g.key_version AS granted FROM environments e JOIN agent_grants g ON g.environment_id=e.id WHERE g.id=$1 FOR UPDATE OF e",
        [target],
      );
      if (!state || state.key_version !== state.granted)
        return fail(c, 409, "grant_stale", "Ask an owner to renew this grant");
      const secret = await tx.one(
        "SELECT s.id,s.current_version_id,s.rotate_enabled,s.rotate_interval_days,s.rotated_at,s.rotate_started_at,v.ciphertext FROM secrets s JOIN secret_versions v ON v.id=s.current_version_id WHERE s.environment_id=$1 AND s.key_name=$2 AND s.deleted_at IS NULL",
        [env, name],
      );
      if (Boolean(secret) === (permission === "create"))
        return fail(
          c,
          409,
          "conflict",
          "Secret state does not match operation",
        );
      // An agent made before X-Wing gets its new public key the first time it is used.
      if (state.encryption !== "master" && !isPostQuantumBox(state.envelope) && (await postQuantumOn(tx)))
        await tx.exec("UPDATE agents SET public_key=$2 WHERE id=$1 AND length(public_key)=32", [id, Buffer.from(publicKeyOf(privateKey(key)))]);
      const cipher =
        state.encryption === "master"
          ? deps.cipher
          : await aesCipher(
              await open(
                privateKey(key),
                state.envelope,
                agentBound(id, env, state.key_version),
              ),
              true,
            );
      const previous = rotation && secret && op !== "disable" ? await cipher.open(secret.ciphertext, secretBound(env,name)) : "";
      const eligible = rotation && canRotate(name,previous);
      if (rotation && op === "status") return c.json({eligible, enabled:secret!.rotate_enabled,
        interval_days:secret!.rotate_interval_days, rotated_at:secret!.rotated_at});
      if (rotation && (op === "enable" || op === "rotate") && !eligible)
        return fail(c,400,"invalid_request","This variable cannot be rotated");
      const detail = op === "enable" ? "Enable rotation every " + days + " days"
        : op === "disable" ? "Disable rotation" : op === "generate" ? "Generate a new " + length + "-character value" : "Replace the current secret now";
      if (grant.approval || rotation) {
        // A decision only authorizes this exact payload. Never persist a proposed value.
        const tag = writing || rotation || session
          ? createHmac("sha256", key)
              .update(JSON.stringify([target, action, rotation ? [op,days,length,secret?.current_version_id,secret?.rotate_enabled,secret?.rotate_interval_days,secret?.rotate_started_at] : writing ? b.value : null, session ?? null]))
              .digest("hex")
          : "";
        if (!b.request) {
          const req = await tx.one(
            "INSERT INTO agent_requests(agent_id,grant_id,action,reason,argument_tag,session_id) VALUES($1,$2,$3,$4,$5,$6) RETURNING id",
            [
              id,
              target,
              action,
              grant.project +
                "/" +
                grant.environment +
                "/" +
                name +
                (rotation ? " · " + detail : action === "use" ? " → " + grant.repository : ""),
              tag, session ?? null,
            ],
          );
          await event(tx, id, "pending", target);
          await alertOwners(req!.id);
          return c.json({ status: "pending", request: req!.id }, 202);
        }
        if (
          !uuid(b.request) ||
          !(await tx.exec(
            "UPDATE agent_requests SET status='consumed' WHERE id=$1 AND agent_id=$2 AND grant_id=$3 AND action=$4 AND argument_tag=$5 AND status='approved' AND expires_at>now()",
            [b.request, id, target, action, tag],
          ))
        )
          return denied(c);
      }
      if (rotation) {
        if (op === "enable" || op === "disable") {
          await tx.exec(`UPDATE secrets SET rotate_enabled=$2,rotate_interval_days=COALESCE($3,rotate_interval_days),
            rotate_started_at=CASE WHEN $2 AND NOT rotate_enabled THEN now() ELSE rotate_started_at END WHERE id=$1`,
            [secret!.id,op === "enable",days ?? null]);
        } else {
          const size = op === "generate" ? length : replacementLength(previous);
          await tx.exec("UPDATE environments SET revision=revision+1 WHERE id=$1",[env]);
          await writeVersion(tx,cipher,"",env,name,randomSecret(size));
          if (op === "rotate") await tx.exec("UPDATE secrets SET rotated_at=now() WHERE id=$1",[secret!.id]);
        }
        await event(tx,id,"rotation."+op,target);
        return c.json({ok:true});
      }
      if (writing || action === "delete") {
        await tx.exec(
          "UPDATE environments SET revision=revision+1 WHERE id=$1",
          [env],
        );
        if (writing) await writeVersion(tx, cipher, "", env, name, b.value);
        else
          await tx.exec("UPDATE secrets SET deleted_at=now() WHERE id=$1", [
            secret!.id,
          ]);
        await event(tx, id, action, target);
        return c.json({ ok: true });
      }
      const value = await cipher.open(
        secret!.ciphertext,
        secretBound(env, name),
      );
      if (action === "read") {
        await event(tx, id, action, target);
        return c.json({ value });
      }
      if (action !== "use") return denied(c);
      const result = await workflow(
        grant.repository,
        value,
        deps.config.agentEndpoints ?? [],
      ).catch(() => null);
      await event(tx, id, result ? "use" : "provider_error", target);
      return result
        ? c.json(result)
        : fail(c, 502, "provider_error", "Workflow status unavailable");
    });
  } catch (error) {
    if (action === "placeholders" && (error as { code?: string })?.code === "42703") {
      return fail(c, 503, "migration_required", "Secret requests need database migrations 038 and 039. Ask the Envi administrator to apply them.");
    }
    return fail(c, 409, "unavailable", "Check the grant and environment");
  }
}
