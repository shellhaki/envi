import { agentInstructions } from "./agent-instructions";
import { connections, optionalField } from "./connections";
import { hashToken, randomToken } from "../crypto";
import { concat, deriveKey, publicKeyOf } from "../envelope";
import { fail, throttled, param, type Ctx } from "../http";
import { postQuantumOn } from "../services/keys";
import type { Queryable } from "../db";
import { validAccessMinutes } from "../services/access";
import { agentLimit, allowNewAgent, Refusal } from "../services/billing";

// Named secret grants were removed on 25 December 2026. Older CLIs still offer their tools.
const removedActions = ["discover", "read", "use", "create", "update", "delete", "activity", "rotation"];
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
        SELECT e.id,e.project_id,e.name,e.is_production,p.name project,p.org_id FROM environments e JOIN projects p ON p.id=e.project_id WHERE p.kind='cloud' AND p.org_id IN (SELECT org_id FROM managed) ORDER BY p.name,e.name
      ) entry), '[]') AS environments,
      COALESCE((SELECT json_agg(entry) FROM (
        SELECT id,agent_id,action,reason,expires_at,environment_id,capability,resource FROM agent_requests WHERE agent_id IN (SELECT id FROM agents WHERE id IN (SELECT id FROM owned) AND state='active' AND expires_at>now()) AND status='pending' AND expires_at>now()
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
        (agent) => agent.org_id === org.id && agent.state !== "revoked",
      ).length,
    })),
  );
  return c.json({
    ...dashboard,
    orgs,
    // A dashboard tab opened before grants were removed refuses a reply without these.
    roles: [],
    grants: [],
  });
}

export async function manage(c: Ctx) {
  c.header("Cache-Control", "no-store");
  const deps = c.env.deps,
    user = c.get("userId");
  const body = await c.req.json().catch(() => null);
  if (
    !uuid(body?.org) ||
    c.get("userPermission") ||
    !(await deps.db.one(`SELECT 1 WHERE $2::uuid IN (${adminOrgs})`, [
      user,
      body.org,
    ]))
  )
    return denied(c);
  if (await throttled(c, "agent-admin:" + user, 120, 60))
    return fail(c, 429, "limited", "Try again later");
  try {
    return await deps.db.transaction(async (tx) => {
      const { org, action, name } = body;
      if (action === "create" || action === "rotate") {
        const key = "envi_agent_" + randomToken();
        const days = body.days;
        if (days !== undefined && days !== "never" && (!Number.isInteger(days) || days < 1 || days > 365)) return invalid(c);
        if (body.expires_in_minutes !== undefined && !validAccessMinutes(body.expires_in_minutes)) return invalid(c);
        const minutes = body.expires_in_minutes !== undefined ? body.expires_in_minutes : typeof days === "number" ? days * 1440 : null;
        const args = [
          org,
          await hashToken(key),
          Buffer.from(publicKeyOf((await postQuantumOn(tx)) ? privateKey(key) : privateKey(key).subarray(32))),
          minutes,
        ];
        let row;
        if (action === "create") {
          if (!label(name)) return invalid(c);
          const projects = body.projects === undefined ? [] : body.projects;
          if (!Array.isArray(projects) || projects.some((selection) =>
            !uuid(selection?.project) || ["production", "runtime", "create_env"].some(
              (flag) => selection[flag] !== undefined && typeof selection[flag] !== "boolean",
            )
          )) return invalid(c);
          if (projects.length) {
            // Validate the entire selection before writing anything. Duplicate
            // IDs, local projects and projects outside this workspace fail closed.
            const allowed = await tx.query(
              "SELECT id FROM projects WHERE org_id=$1 AND kind='cloud' AND id=ANY($2::uuid[]) FOR SHARE",
              [org, projects.map((selection) => selection.project)],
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
          if (!uuid(body.agent)) return invalid(c);
          row = await tx.one(
            "UPDATE agents SET key_hash=$2,public_key=$3,expires_at=CASE WHEN $6::boolean THEN COALESCE(statement_timestamp()+make_interval(mins => $4::integer),'infinity'::timestamptz) ELSE expires_at END WHERE org_id=$1 AND id=$5 AND state!='revoked' RETURNING id",
            [...args, body.agent, body.expires_in_minutes !== undefined || days !== undefined],
          );
          if (!row) return denied(c);
          await tx.exec("UPDATE agent_sessions SET ended_at=now() WHERE agent_id=$1 AND ended_at IS NULL",[body.agent]);
          await tx.exec("DELETE FROM agent_connections WHERE agent_id=$1", [
            row.id,
          ]);
          await tx.exec("DELETE FROM agent_requests WHERE agent_id=$1", [
            row.id,
          ]);
        }
        await event(tx, row!.id, action, "identity", user);
        return c.json({ id: row!.id, key }, 201);
      }
      if (!uuid(body.agent)) return invalid(c);
      const agent = await tx.one(
        "SELECT * FROM agents WHERE org_id=$1 AND id=$2 AND (state!='revoked' OR $3 IN ('edit_agent','delete_agent')) FOR UPDATE",
        [org, body.agent, action],
      );
      if (!agent) return denied(c);
      const id = agent.id;
      let target = "identity";
      if (action === "end_session" && uuid(body.session)) {
        const ended=await tx.one("UPDATE agent_sessions SET ended_at=now() WHERE id=$1 AND agent_id=$2 AND ended_at IS NULL RETURNING id",[body.session,id]);
        if (!ended) return invalid(c);
        await expireDecisions(tx,ended.id);
        target=ended.id;
      } else if (action === "edit_agent") {
        if (!label(name)) return invalid(c);
        if (body.expires_in_minutes === undefined) {
          await tx.exec("UPDATE agents SET name=$2 WHERE id=$1", [id, name]);
        } else {
          if (agent.state === "revoked" || !validAccessMinutes(body.expires_in_minutes)) return invalid(c);
          await tx.exec(
            "UPDATE agents SET name=$2,expires_at=COALESCE(statement_timestamp()+make_interval(mins => $3::integer),'infinity'::timestamptz) WHERE id=$1",
            [id, name, body.expires_in_minutes],
          );
        }
      } else if (action === "delete_agent") {
        await tx.exec("DELETE FROM agents WHERE id=$1", [id]);
        return c.json({ ok: true });
      } else if (action === "edit_connection" && uuid(body.connection)) {
        const { production, create_env, runtime } = body;
        if ([production, create_env, runtime].some((flag) => typeof flag !== "boolean"))
          return invalid(c);
        const connection = await tx.one(
          "UPDATE agent_connections SET production=$3,create_env=$4,runtime=$5 WHERE id=$1 AND agent_id=$2 RETURNING project_id",
          [body.connection, id, production, create_env, runtime],
        );
        if (!connection) return denied(c);
        await tx.exec(`UPDATE agent_task_requests r SET status='expired' FROM environments e
            WHERE r.connection_id=$1 AND e.id=r.environment_id AND r.status IN ('pending','approved_once')
            AND ((e.is_production AND NOT $2) OR $3)`, [body.connection,production,!runtime]);
        if (!production) await tx.exec("DELETE FROM agent_requests WHERE connection_id=$1 AND environment_id IN (SELECT id FROM environments WHERE is_production)",[body.connection]);
        if (!runtime) await tx.exec("DELETE FROM agent_task_approvals WHERE connection_id=$1",[body.connection]);
        if (!production || !runtime) {
          // Keep the request and session recipient. Require fresh approval
          // for values that go out of scope and are later allowed again.
          await tx.exec(
            `UPDATE agent_placeholders h SET sealed_value=NULL,version_id=NULL
             FROM environments e WHERE h.connection_id=$1 AND e.id=h.environment_id
             AND (NOT $2::boolean OR (e.is_production AND NOT $3::boolean))
             AND (h.sealed_value IS NOT NULL OR h.version_id IS NOT NULL)`,
            [body.connection, runtime, production],
          );
        }
        target = connection.project_id;
      } else if (action === "connect" && uuid(body.project)) {
        if (
          !(await tx.exec(
            "INSERT INTO agent_connections(agent_id,project_id,production,create_env,runtime) SELECT $1,id,$3,$4,$5 FROM projects WHERE id=$2 AND org_id=$6 AND kind='cloud' ON CONFLICT DO NOTHING",
            [
              id,
              body.project,
              body.production === true,
              body.create_env === true,
              body.runtime === true,
              org,
            ],
          ))
        )
          return invalid(c);
        target = body.project;
      } else if (action === "disconnect" && uuid(body.connection)) {
        if (
          !(await tx.exec(
            "DELETE FROM agent_connections WHERE agent_id=$1 AND id=$2",
            [id, body.connection],
          ))
        )
          return denied(c);
        target = body.connection;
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
          await tx.exec(`UPDATE agent_task_requests SET status='expired' WHERE connection_id IN
              (SELECT id FROM agent_connections WHERE agent_id=$1) AND status IN ('pending','approved_once')`,[id]);
        }
        if (state === "revoked") {
          await tx.exec("DELETE FROM agent_connections WHERE agent_id=$1", [
            id,
          ]);
        }
      } else if (["approve", "deny"].includes(action) && uuid(body.request)) {
        const pending = await tx.one(`SELECT r.* FROM agent_requests r JOIN agents a ON a.id=r.agent_id
          WHERE r.id=$1 AND r.agent_id=$2 AND r.status='pending' AND r.expires_at>now()
            AND a.state='active' AND a.expires_at>now()
            AND ($3::uuid IS NULL OR r.environment_id IN (SELECT id FROM environments WHERE project_id=$3))
          FOR UPDATE OF r`,[body.request,id,body.project ?? null]);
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
            "UPDATE agent_requests SET status=$3 WHERE agent_id=$1 AND id=$2 AND status='pending' AND expires_at>now() AND EXISTS(SELECT 1 FROM agents WHERE id=$1 AND state='active' AND expires_at>now()) AND ($4::uuid IS NULL OR environment_id IN (SELECT id FROM environments WHERE project_id=$4))",
            [id, body.request, action === "approve" ? "approved" : "denied", body.project ?? null],
          ))
        )
          return invalid(c);
        target = body.request;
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
      "Check for a duplicate name",
    );
  }
}

async function expireDecisions(tx: Queryable, session: string) {
  await tx.exec(`UPDATE agent_task_requests SET status='expired' WHERE session_id=$1 AND status IN ('pending','approved_once')`, [session]);
}

export async function invoke(c: Ctx) {
  c.header("Cache-Control", "no-store");
  const deps = c.env.deps,
    action = param(c, "action");
  const key = c.req
    .header("Authorization")
    ?.match(/^Bearer (envi_agent_[a-f0-9]{64})$/)?.[1];
  if (!key) return denied(c);
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object") return invalid(c);
  const session = c.req.header("X-Envi-Session");
  if (session !== undefined && !uuid(session)) return invalid(c);
  const digest = await hashToken(key);
  async function authenticate(tx: Queryable) {
    const agent = await tx.one(
      "UPDATE agents SET last_used_at=CASE WHEN $2 THEN last_used_at ELSE statement_timestamp() END WHERE key_hash=$1 AND state='active' AND expires_at>clock_timestamp() RETURNING id,name,org_id,NULLIF(expires_at,'infinity') AS expires_at",
      [digest, action === "heartbeat" || action === "session_end"]);
    if (!agent || !session) return agent;
    if (action === "whoami") {
      const created = await tx.one("INSERT INTO agent_sessions(id,agent_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING id",[session,agent.id]);
      if (created) await event(tx,agent.id,"session_started",session);
    }
    const liveSession = await tx.one(`UPDATE agent_sessions SET seen_at=now(),ended_at=CASE WHEN $3 THEN now() ELSE NULL END
      WHERE id=$1 AND agent_id=$2 AND ended_at IS NULL AND seen_at>now()-interval '60 seconds' RETURNING id`,
      [session,agent.id,action==="session_end"]);
    if (!liveSession) return null;
    if (action==="session_end") {
      await expireDecisions(tx,session);
      await event(tx,agent.id,"session_ended",session);
    }
    return agent;
  }
  try {
    return await deps.db.transaction(async (tx) => {
      const agent = await authenticate(tx);
      if (!agent) return denied(c);
      const id = agent.id;
      if (session && (action === "heartbeat" || action === "session_end")) {
        if (await throttled(c, "session:" + session, 20, 60))
          return fail(c, 429, "limited", "Try again later");
        return c.json({ok:true});
      }
      if (await throttled(c, "agent:" + id, 100, 60))
        return fail(c, 429, "limited", "Try again later");

      if (session && action === "task_result" && uuid(body.environment) && typeof body.task === "string" && body.task.trim() && body.task.length <= 128 &&
          ["completed","failed"].includes(body.result)) {
        if (!await tx.one(`SELECT 1 FROM agent_connections ac JOIN environments e ON e.project_id=ac.project_id
          WHERE ac.agent_id=$1 AND ac.runtime AND e.id=$2 AND (NOT e.is_production OR ac.production)`,[id,body.environment])) return denied(c);
        await event(tx,id,"reported_"+body.result,body.environment+"/"+body.task+"/"+session);
        return c.json({ok:true});
      }
      if (
        [
          "connections",
          "environment",
          "placeholders",
          "readiness",
          "runtime",
        ].includes(action)
      )
        return connections(c, tx, agent, action, body);
      if (removedActions.includes(action))
        return fail(c, 410, "removed", "Agents no longer use secret grants. Update the Envi CLI, then use envi_placeholders and envi_task.");
      if (action === "whoami")
        return c.json({ agent, mcp: agentInstructions(body.mcp_revision) });
      if (action === "requests")
        return c.json({
          requests: await tx.query(
            "SELECT id,action,status,expires_at,environment_id,capability,resource FROM agent_requests WHERE agent_id=$1 AND expires_at>now()",
            [id],
          ),
        });
      async function alertOwners(request: string) {
        const recipients = await tx.query(`SELECT DISTINCT u.id,u.email,
          u.email_notifications
          FROM users u JOIN memberships m ON m.user_id=u.id
          WHERE m.org_id=$1 AND m.role IN ('owner','admin') AND NOT EXISTS (
          SELECT 1 FROM agent_requests r WHERE r.agent_id=$2 AND r.id<>$3 AND r.status='pending' AND r.expires_at>now())`,[agent!.org_id,id,request]);
        if (!recipients.length || await throttled(c,"agent-inbox:"+id,1,300)) return;
        const url=deps.config.webUrl.replace(/\/+$/,"")+"/dashboard/agents?scope=workspace&agent="+id+"&request="+request;
        deps.background(deps.mailer.sendMany(recipients.filter((recipient:any)=>recipient.email_notifications!==false).map(({email}:any)=>({
          to:email, subject:"Envi · An agent request needs review",
          text:"Open your signed-in approval inbox to review this request. "+url,
          html:'<p>An agent request needs review.</p><a href="'+url.replaceAll("&","&amp;")+'">Review in Envi</a>'
        }))).catch(()=>0));
      }
      if (action === "workflows") {
        if (!uuid(body.environment)) return invalid(c);
        const connection = await tx.one(`SELECT ac.id,e.is_production FROM agent_connections ac
          JOIN environments e ON e.project_id=ac.project_id JOIN projects p ON p.id=e.project_id
          WHERE ac.agent_id=$1 AND e.id=$2 AND p.org_id=$3 AND p.kind='cloud'
          AND (NOT e.is_production OR ac.production)`,[id,body.environment,agent.org_id]);
        if (!connection) return denied(c);
        const args=[connection.id,body.environment];
        const vercel=await tx.one("SELECT target FROM vercel_environments WHERE environment_id=$1 AND enabled AND redeploy AND error IS NULL AND target IN ('preview','production') AND (target!='production' OR $2)",[body.environment,connection.is_production]);
        return c.json({environment:body.environment,production:connection.is_production,vercel:vercel??null});
      }
      if (action === "capability" || action === "deploy") {
        if (!uuid(body.environment) || !label(body.reason)) return invalid(c);
        const connection = await tx.one(`SELECT ac.id,e.is_production FROM agent_connections ac
          JOIN environments e ON e.project_id=ac.project_id JOIN projects p ON p.id=e.project_id
          WHERE ac.agent_id=$1 AND e.id=$2 AND p.org_id=$3 AND p.kind='cloud'
          AND (NOT e.is_production OR ac.production) FOR SHARE OF ac,e`,[id,body.environment,agent.org_id]);
        if (!connection) return denied(c);
        let capability=body.capability, resource=body.resource, mapping=null;
        if (action==="deploy") {
          const vercelEnvironment=await tx.one(`SELECT id,target FROM vercel_environments WHERE environment_id=$1
            AND enabled AND redeploy AND error IS NULL AND target IN ('preview','production')
            AND (target!='production' OR $2) FOR SHARE`,[body.environment,connection.is_production]);
          if (!vercelEnvironment) return denied(c);
          capability="vercel.redeploy";
          resource=vercelEnvironment.target;
          mapping=vercelEnvironment.id;
        } else if (!["task.run","secret.use"].includes(capability)
          || !label(resource)) return invalid(c);
        const existing=await tx.one(`SELECT id FROM agent_requests WHERE agent_id=$1 AND environment_id=$2
          AND capability=$3 AND resource=$4 AND status='pending' AND expires_at>now()`,[id,body.environment,capability,resource]);
        if (existing) return c.json({status:"pending",request:existing.id},202);
        const requestRow=await tx.one(`INSERT INTO agent_requests(agent_id,connection_id,environment_id,action,capability,resource,reason,mapping_id)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,[id,connection.id,body.environment,action,capability,resource,body.reason,mapping]);
        await event(tx,id,"pending",body.environment+"/"+capability);
        await alertOwners(requestRow!.id);
        return c.json({status:"pending",request:requestRow!.id},202);
      }
      if (action === "request" && label(body.reason)) {
        const requestRow = await tx.one(
          "INSERT INTO agent_requests(agent_id,action,reason) VALUES($1,'access',$2) RETURNING id",
          [id, body.reason],
        );
        await event(tx, id, "request", requestRow!.id);
        await alertOwners(requestRow!.id);
        return c.json(requestRow, 202);
      }
      return invalid(c);
    });
  } catch (error) {
    if (action === "placeholders" && (error as { code?: string })?.code === "42703") {
      return fail(c, 503, "migration_required", "Secret requests need database migrations 038 and 039. Ask the Envi administrator to apply them.");
    }
    return fail(c, 409, "unavailable", "Check the environment and try again");
  }
}
