import { isPostQuantumKey, seal } from "../envelope";
import { managersOf } from "../services/notifications";
import type { Queryable, Row } from "../db";
import { fail, param, whoOf, type Ctx } from "../http";
import { allow } from "../services/access";
import { cipherFor, markOf, secretBound } from "../services/keys";
import { checkSecretMap, writeVersion } from "../services/secrets";
import { taskApprovalEmail } from "../emails/taskApproval";
import { escapeHtml } from "../emails/html";

const invalid = (c: Ctx) =>
  fail(c, 400, "invalid", "Check the project, environment and secret names");
const denied = (c: Ctx) => fail(c, 403, "forbidden", "Connection unavailable");
const id = (v: unknown) => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);
// During a rolling upgrade, pre-038 placeholders are required and pre-039
// rows have no guide. Read only those two attributes from the record.
export const optionalField = "COALESCE((to_jsonb(h)->>'optional')::boolean, false)";
const guideField = "COALESCE(to_jsonb(h)->>'how_to_get', '')";
const scope = ` FROM agent_connections ac JOIN projects p ON p.id=ac.project_id JOIN agents a ON a.id=ac.agent_id AND a.org_id=p.org_id JOIN environments e ON e.project_id=p.id AND (NOT e.is_production OR ac.production) WHERE p.kind='cloud' AND a.state='active' AND a.expires_at>now()`;
const sealedBoxes = (rows: Row[], keys: { runnable: boolean }[]) =>
  rows.filter((_, i) => keys[i].runnable).map((r) => ({
    name: r.name,
    box: r.sealed_value.toString("base64"),
  }));
// Approval binds to the exact command a person saw, element for element.
// A matching fingerprint with different argv is a different command.
const sameArgv = (stored: unknown, argv: string[]) =>
  Array.isArray(stored) && stored.length === argv.length &&
  stored.every((a, i) => a === argv[i]);
// A recipient swap must not inherit cards answered for the old recipient:
// approving one would seal the secrets to whoever swapped it in.
const expireOpenRequests = (tx: Queryable, connection: string, env: string) =>
  tx.exec(
    "UPDATE agent_task_requests SET status='expired' WHERE connection_id=$1 AND environment_id=$2 AND status IN ('pending','approved_once')",
    [connection, env],
  );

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
    if (recipient && recipient.length !== 32 && !isPostQuantumKey(recipient)) return invalid(c);
    const recipientChanged = recipient && await tx.one(
      "SELECT 1 FROM agent_placeholders WHERE connection_id=$1 AND environment_id=$2 AND key_name = ANY($3) AND recipient IS DISTINCT FROM $4",
      [conn.id, env, b.keys.map((k: Row) => k.name), recipient],
    );
    const fresh: string[] = [];
    for (const k of b.keys) {
      const row = await tx.one(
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
                           THEN NULL ELSE h.version_id END
         RETURNING (xmax = 0) AS inserted`,
        [conn.id, env, k.name, k.description?.trim() ?? "", recipient, k.optional ?? false, k.how_to_get?.trim() ?? ""],
      );
      if ((row as Row)?.inserted) fresh.push(k.name);
    }
    if (recipientChanged) await expireOpenRequests(tx, conn.id, env);
    await audit(env);
    // Email the managers about names that still need a value. The bell shows them too.
    const where = await tx.one(
      "SELECT e.name environment,p.name project,p.id project_id FROM environments e JOIN projects p ON p.id=e.project_id WHERE e.id=$1", [env]);
    const unfilled = fresh.length ? await tx.query(
      `SELECT h.key_name FROM agent_placeholders h
        LEFT JOIN secrets s ON s.environment_id=h.environment_id AND s.key_name=h.key_name AND s.deleted_at IS NULL
       WHERE h.connection_id=$1 AND h.environment_id=$2 AND s.id IS NULL AND h.key_name = ANY($3)`, [conn.id, env, fresh]) : [];
    if (where && unfilled.length) {
      const names = unfilled.map((r: Row) => r.key_name);
      const managers = await managersOf(tx, where.project_id, env);
      const deps = c.env.deps;
      const link = deps.config.webUrl.replace(/\/+$/, "") +
        `/dashboard/secrets?tools=requests&project=${where.project_id}&environment=${env}`;
      deps.background(deps.mailer.sendMany(
        managers.filter((m: Row) => m.email_notifications !== false).map((m: Row) => ({
          to: m.email,
          subject: `${agent.name} needs secrets for ${where.project}`,
          text: `${agent.name} requested: ${names.join(", ")} (${where.project}, ${where.environment}).\n\nFill them in Envi: ${link}`,
          html: `<p>${escapeHtml(agent.name)} requested: <strong>${escapeHtml(names.join(", "))}</strong> (${escapeHtml(where.project)}, ${escapeHtml(where.environment)}).</p><p><a href="${escapeHtml(link)}">Fill them in Envi</a></p>`,
        })) ).catch(() => 0));
    }
  }
  if (action === "runtime" && conn.runtime && typeof b.recipient === "string") {
    const recipient = Buffer.from(b.recipient, "base64");
    if (recipient.length === 32) {
      const swapped = await tx.exec(
        `UPDATE agent_placeholders SET recipient=$3, sealed_value=NULL, version_id=NULL
          WHERE connection_id=$1 AND environment_id=$2 AND recipient IS DISTINCT FROM $3`,
        [conn.id, env, recipient],
      );
      if (swapped) await expireOpenRequests(tx, conn.id, env);
    }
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
    if (!conn.runtime || !keys.length || keys.some((k) => !k.optional && !k.filled))
      return denied(c);
    // Approval binds to what the task runs, not its name: the wrapper sends a
    // fingerprint of the command and working tree, and secrets only move when
    // that fingerprint is allowlisted, allowed once, or newly approved.
    const secretNames = keys.filter((k) => k.filled).map((k) => k.name).sort();
    const allRunnable = keys.filter((k) => k.filled).every((k) => k.runnable);
    if (!secretNames.length) return c.json({ boxes: [] });
    const task = b.task;
    if (
      !task || typeof task.name !== "string" || !task.name.trim() || task.name.length > 128 ||
      !Array.isArray(task.argv) || !task.argv.length || task.argv.length > 64 ||
      task.argv.some((a: unknown) => typeof a !== "string" || !a || a.length > 512) ||
      typeof task.fingerprint !== "string" || !/^[0-9a-f]{64}$/.test(task.fingerprint) ||
      (task.description !== undefined &&
        (typeof task.description !== "string" || task.description.length > 480)) ||
      (task.changed_files !== undefined &&
        (!Array.isArray(task.changed_files) || task.changed_files.length > 100 ||
          task.changed_files.some((f: unknown) => typeof f !== "string" || f.length > 512)))
    )
      return fail(c, 403, "task_approval_required",
        "This task needs approval bound to its code. Update the Envi CLI and run it again.");
    // Older CLIs send no description, and block the task's network access without the removed proxy.
    const description = (task.description ?? "").trim();
    if (!description)
      return fail(c, 400, "cli_outdated",
        "This version of the Envi CLI can't run commands any more. Run `envi update now`, then restart the agent.");
    const where = await tx.one(
      "SELECT e.name environment,e.is_production,p.name project,p.id project_id FROM environments e JOIN projects p ON p.id=e.project_id WHERE e.id=$1",
      [env],
    );
    const allowed = await tx.one(
      "SELECT * FROM agent_task_approvals WHERE connection_id=$1 AND environment_id=$2 AND task_name=$3",
      [conn.id, env, task.name],
    );
    const sameSecrets = allowed &&
      JSON.stringify([...allowed.secret_names].sort()) === JSON.stringify(secretNames);
    if (allowed && allowed.fingerprint === task.fingerprint && sameArgv(allowed.argv, task.argv) && sameSecrets && allRunnable && !where!.is_production) {
      await audit(env);
      return c.json({ boxes: sealedBoxes(rows, keys) });
    }
    // "unlock": the command is always allowed, but its secrets are still sealed for an earlier session or value.
    const reason = where!.is_production ? "production"
      : !allowed ? "new"
      : allowed.fingerprint !== task.fingerprint || !sameArgv(allowed.argv, task.argv) ? "changed"
      : !sameSecrets ? "new_secret" : "unlock";
    // Expire stale open requests so a forgotten card never approves later.
    await tx.exec(
      "UPDATE agent_task_requests SET status='expired' WHERE connection_id=$1 AND environment_id=$2 AND task_name=$3 AND status IN ('pending','approved_once') AND (expires_at<=now() OR session_id IN (SELECT id FROM agent_sessions WHERE ended_at IS NOT NULL OR seen_at<=now()-interval '60 seconds'))",
      [conn.id, env, task.name],
    );
    let open: Row | null | undefined = await tx.one(
      `SELECT * FROM agent_task_requests WHERE connection_id=$1 AND environment_id=$2
        AND task_name=$3 AND fingerprint=$4 AND status IN ('pending','approved_once','denied')
        ORDER BY created_at DESC LIMIT 1`,
      [conn.id, env, task.name, task.fingerprint],
    );
    if (open?.status === "approved_once" && !sameArgv(open.argv, task.argv))
      // The single use was granted for a different command. Do not deliver and
      // do not consume it: an honest retry of the approved command still works.
      // The open-request unique index leaves no room for a parallel card, so
      // this command asks afresh once that approval is used or expires.
      return c.json({ error: "task_approval_required",
        message: "A person approved a different command for this task. Run that command, or wait for its approval to expire and start this command again.",
        approval: { id: open.id, status: "approved_once", reason: open.reason } }, 403);
    if (open && (JSON.stringify([...open.secret_names].sort()) !== JSON.stringify(secretNames) ||
        (open.status === "approved_once" && !allRunnable) ||
        (open.status === "pending" && !sameArgv(open.argv, task.argv)))) {
      // The secrets or command changed under an open card, so it no longer describes this run. Ask again.
      await tx.exec("UPDATE agent_task_requests SET status='expired' WHERE id=$1", [open.id]);
      open = null;
    }
    if (open?.status === "approved_once") {
      // Claim the single use atomically: a concurrent retry must not reuse it.
      const claimed = await tx.one(
        "UPDATE agent_task_requests SET status='consumed' WHERE id=$1 AND status='approved_once' AND argv=$3::jsonb AND expires_at>now() AND session_id IS NOT DISTINCT FROM $2::uuid RETURNING id",
        [open.id,c.req.header("X-Envi-Session") ?? null, JSON.stringify(task.argv)],
      );
      if (claimed) {
        await audit(env);
        return c.json({ boxes: sealedBoxes(rows, keys) });
      }
      return fail(c, 403, "task_approval_required", "That approval was already used. Run the task again to ask afresh.");
    }
    if (open?.status === "denied")
      return c.json({ error: "task_denied", message: "A person denied this exact task. Change the code or ask them to reconsider in Secrets.",
        approval: { id: open.id, status: "denied", reason: open.reason } }, 403);
    let request: Row | null | undefined = open?.status === "pending" ? open : null;
    if (!request) {
      const recent = await tx.one(
        "SELECT count(*)::int AS n FROM agent_task_requests WHERE connection_id=$1 AND created_at>now()-interval '1 hour'",
        [conn.id],
      );
      if (recent!.n >= 20)
        return fail(c, 429, "limited", "Too many task approval requests recently. Answer the pending cards in Secrets first.");
      request = await tx.one(
        `INSERT INTO agent_task_requests(connection_id,environment_id,task_name,argv,fingerprint,secret_names,changed_files,reason,session_id,description)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (connection_id,environment_id,task_name,fingerprint)
           WHERE status IN ('pending','approved_once','denied') DO NOTHING
         RETURNING *`,
        [conn.id, env, task.name, JSON.stringify(task.argv), task.fingerprint,
         secretNames, task.changed_files ?? [], reason, c.req.header("X-Envi-Session") ?? null, description],
      );
      if (request) {
        await tx.exec(
          "INSERT INTO agent_events(agent_id,action,target) VALUES($1,'task_approval_requested',$2)",
          [agent.id, env + "/" + task.name],
        );
        const managers = await managersOf(tx, where!.project_id, env);
        const deps = c.env.deps;
        const command = task.argv.join(" ");
        deps.background(
          deps.mailer.sendMany(managers.filter((m: Row) => m.email_notifications !== false).map((m: Row) => taskApprovalEmail(
            m.email, agent.name, command, where!.project, where!.environment,
            secretNames, reason, deps.config.webUrl, description,
          ))).catch(() => 0),
        );
      } else {
        request = await tx.one(
          `SELECT * FROM agent_task_requests WHERE connection_id=$1 AND environment_id=$2
            AND task_name=$3 AND fingerprint=$4 AND status='pending'`,
          [conn.id, env, task.name, task.fingerprint],
        );
      }
    }
    return c.json({ error: "task_approval_required",
      message: `Waiting for a person to allow ${agent.name} to run "${task.argv.join(" ")}" in Secrets.`,
      approval: { id: request?.id, status: "pending", reason } }, 403);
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
        "SELECT 1 FROM secrets s WHERE s.environment_id=$1 AND s.key_name=$2 AND s.deleted_at IS NULL",
        [env, h.key_name],
      );
      if (current)
        return fail(c, 409, "changed", "Refresh secrets and try again");
      const value = b.value;
      if (typeof value !== "string" || !value || checkSecretMap({ [h.key_name]: value }))
        return invalid(c);
      await tx.exec("UPDATE environments SET revision=revision+1 WHERE id=$1", [env]);
      await writeVersion(tx, cipher, user, env, h.key_name, value);
      await tx.exec(
        "INSERT INTO agent_events(agent_id,actor_id,action,target) VALUES($1,$2,$3,$4)",
        [h.agent, user, "filled", env + "/" + h.key_name],
      );
      return c.json({ ok: true });
    });
  } catch {
    return fail(c, 409, "unavailable", "Unlock the environment and retry");
  }
}

// taskApprovals lists pending task cards and the allowlist for an environment.
export async function taskApprovals(c: Ctx) {
  const env = param(c, "id"),
    user = c.get("userId"),
    deps = c.env.deps;
  if (!id(env) || !user || c.get("userPermission")) return denied(c);
  try {
    await allow(deps.db, user, env, "write");
  } catch {
    return denied(c);
  }
  const pendingRows = await deps.db.query(
    `SELECT r.id,a.id agent_id,a.name agent,r.task_name,r.argv,r.fingerprint,r.secret_names,
            r.changed_files,r.description,r.reason,r.created_at,r.expires_at,
            e.name environment,e.is_production,p.name project
       FROM agent_task_requests r
       JOIN agent_connections ac ON ac.id=r.connection_id
       JOIN agents a ON a.id=ac.agent_id
       JOIN environments e ON e.id=r.environment_id
       JOIN projects p ON p.id=e.project_id AND p.org_id=a.org_id
      WHERE r.environment_id=$1 AND r.status='pending' AND r.expires_at>now()
          AND ac.project_id=e.project_id AND (NOT e.is_production OR ac.production)
          AND (r.session_id IS NULL OR EXISTS (SELECT 1 FROM agent_sessions s WHERE s.id=r.session_id
            AND s.agent_id=a.id AND s.ended_at IS NULL AND s.seen_at>now()-interval '60 seconds')) AND ac.runtime
        AND a.state='active' AND a.expires_at>now()
      ORDER BY r.created_at`,
    [env],
  );
  const allowedRows = await deps.db.query(
    `SELECT t.id,a.name agent,t.task_name,t.argv,t.fingerprint,t.secret_names,t.description,
            t.approved_by,t.created_at,t.updated_at
       FROM agent_task_approvals t
       JOIN agent_connections ac ON ac.id=t.connection_id
       JOIN agents a ON a.id=ac.agent_id
      WHERE t.environment_id=$1 ORDER BY t.task_name`,
    [env],
  );
  const shape = (r: Row) => ({ ...r, command: (r.argv as string[]).join(" ") });
  return c.json({ pending: pendingRows.map(shape), allowed: allowedRows.map(shape) });
}

// decideTaskApproval answers a card: once, always (store the fingerprint),
// deny (remembered for that fingerprint), or revoke an allowlist entry.
export async function decideTaskApproval(c: Ctx) {
  const env = param(c, "id"),
    user = c.get("userId"),
    deps = c.env.deps;
  const b = await c.req.json().catch(() => null);
  if (!id(env) || !id(b?.id) || !user || c.get("userPermission") ||
      !["once", "always", "deny", "revoke"].includes(b?.decision))
    return denied(c);
  try {
    await allow(deps.db, user, env, "manage");
  } catch {
    return denied(c);
  }
  return deps.db.transaction(async (tx) => {
    await allow(tx, user, env, "manage");
    if (b.decision === "revoke") {
      const gone = await tx.one(
        "DELETE FROM agent_task_approvals WHERE id=$1 AND environment_id=$2 RETURNING connection_id,task_name",
        [b.id, env],
      );
      if (!gone) return denied(c);
      const agent = await tx.one(
        "SELECT agent_id FROM agent_connections WHERE id=$1", [gone.connection_id]);
      await tx.exec(
        "INSERT INTO agent_events(agent_id,actor_id,action,target) VALUES($1,$2,'task_approval_revoked',$3)",
        [agent!.agent_id, user, env + "/" + gone.task_name],
      );
      return c.json({ ok: true });
    }
    const r = await tx.one(
      `SELECT r.*,ac.agent_id,(SELECT is_production FROM environments WHERE id=r.environment_id) AS production FROM agent_task_requests r
         JOIN agent_connections ac ON ac.id=r.connection_id
        WHERE r.id=$1 AND r.environment_id=$2 AND r.status='pending' AND r.expires_at>now()
          AND (r.session_id IS NULL OR EXISTS (SELECT 1 FROM agent_sessions s WHERE s.id=r.session_id AND s.agent_id=ac.agent_id AND s.ended_at IS NULL AND s.seen_at>now()-interval '60 seconds'))
          AND EXISTS (SELECT 1 FROM agents a JOIN environments e ON e.id=r.environment_id
            WHERE a.id=ac.agent_id AND a.state='active' AND a.expires_at>now()
            AND e.project_id=ac.project_id AND (NOT e.is_production OR ac.production)) AND ac.runtime
        FOR UPDATE OF r`,
      [b.id, env],
    );
    if (!r) return fail(c, 409, "changed", "This request was already answered or expired. Refresh Secrets.");
    if (r.production && b.decision === "always") return invalid(c);
    // Unlocking relies on an earlier "always allow", so it must still stand.
    const unlock = r.reason === "unlock" && b.decision !== "deny";
    if (unlock && !(await tx.one(
      "SELECT 1 FROM agent_task_approvals WHERE connection_id=$1 AND environment_id=$2 AND task_name=$3 AND fingerprint=$4 AND argv=$5::jsonb FOR SHARE",
      [r.connection_id, env, r.task_name, r.fingerprint, JSON.stringify(r.argv)])))
      return fail(c, 409, "changed", "This command is no longer always allowed. Run it again to ask afresh.");
    // Seal first: an approval that cannot seal must not be recorded, or the
    // agent loops on a burned allow-once with no prompt to answer.
    let sealed: { id: string; box: Buffer; version: string }[] = [];
    if (b.decision !== "deny") {
      const cipher = await cipherFor(deps, whoOf(c), { kind: "environment", id: env }, true).catch(() => null);
      if (!cipher) return fail(c, 409, "unavailable", "Unlock the environment and retry");
      const holders = await tx.query(
        `SELECT h.id,h.key_name,h.recipient,v.ciphertext,s.current_version_id
           FROM agent_placeholders h
           JOIN secrets s ON s.environment_id=h.environment_id AND s.key_name=h.key_name AND s.deleted_at IS NULL
           JOIN secret_versions v ON v.id=s.current_version_id
          WHERE h.connection_id=$1 AND h.environment_id=$2 AND h.key_name = ANY($3) AND h.recipient IS NOT NULL`,
        [r.connection_id, env, r.secret_names],
      );
      if (holders.length !== r.secret_names.length)
        return fail(c, 409, "changed", "Some requested secrets are no longer filled. Refresh and try again.");
      for (const h of holders) {
        const value = await cipher.open(h.ciphertext, secretBound(env, h.key_name)).catch(() => null);
        if (typeof value !== "string")
          return fail(c, 409, "unavailable", "Unlock the environment and retry");
        sealed.push({ id: h.id, version: h.current_version_id,
          box: Buffer.from(await seal(h.recipient, new TextEncoder().encode(value), secretBound(env, h.key_name))) });
      }
    }
    const status = b.decision === "once" && !unlock ? "approved_once"
      : b.decision !== "deny" ? "approved_always" : "denied";
    await tx.exec(
      "UPDATE agent_task_requests SET status=$2,decided_by=$3,decided_at=now() WHERE id=$1",
      [r.id, status, user],
    );
    if (b.decision === "always")
      await tx.exec(
        `INSERT INTO agent_task_approvals(connection_id,environment_id,task_name,argv,fingerprint,secret_names,approved_by,description)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT(connection_id,environment_id,task_name) DO UPDATE SET
           argv=excluded.argv,fingerprint=excluded.fingerprint,
           secret_names=excluded.secret_names,approved_by=excluded.approved_by,description=excluded.description,updated_at=now()`,
        [r.connection_id, env, r.task_name, JSON.stringify(r.argv), r.fingerprint, r.secret_names, user, r.description ?? ""],
      );
    for (const s of sealed)
      await tx.exec("UPDATE agent_placeholders SET sealed_value=$2,version_id=$3 WHERE id=$1", [s.id, s.box, s.version]);
    await tx.exec(
      "INSERT INTO agent_events(agent_id,actor_id,action,target) VALUES($1,$2,$3,$4)",
      [r.agent_id, user, "task_" + status, env + "/" + r.task_name],
    );
    return c.json({ ok: true });
  });
}

// myApprovals is the bell: everything waiting for this person, in every project they manage.
export async function myApprovals(c: Ctx) {
  c.header("Cache-Control", "no-store");
  const user = c.get("userId"), db = c.env.deps.db;
  if (!user || c.get("userPermission")) return denied(c);
  const managed = `(p.org_id IN (SELECT org_id FROM memberships WHERE user_id=$1 AND role IN ('owner','admin'))
    OR EXISTS (SELECT 1 FROM active_access_grants g WHERE g.subject_user_id=$1 AND g.project_id=p.id
      AND g.permission='manage' AND (g.environment_id=e.id OR (g.environment_id IS NULL AND NOT e.is_production))))`;
  const joined = `JOIN agent_connections ac ON ac.id=r.connection_id
    JOIN agents a ON a.id=ac.agent_id AND a.state='active' AND a.expires_at>now()
    JOIN environments e ON e.id=r.environment_id AND e.project_id=ac.project_id AND (ac.production OR NOT e.is_production)
    JOIN projects p ON p.id=e.project_id AND p.org_id=a.org_id`;
  const live = `(r.session_id IS NULL OR EXISTS (SELECT 1 FROM agent_sessions s
    WHERE s.id=r.session_id AND s.ended_at IS NULL AND s.seen_at>now()-interval '60 seconds'))`;
  const [commands, secrets, access, settings] = await Promise.all([
    db.query(
      `SELECT r.id,a.id agent_id,a.name agent,r.argv,r.secret_names,r.changed_files,r.description,r.reason,r.created_at,
              e.id environment_id,e.name environment,e.is_production,p.name project
         FROM agent_task_requests r ${joined}
        WHERE r.status='pending' AND r.expires_at>now() AND ac.runtime AND ${live} AND ${managed}
        ORDER BY r.created_at LIMIT 50`, [user]),
    db.query(
      `SELECT min(r.id::text) id,a.id agent_id,a.name agent,array_agg(r.key_name ORDER BY r.key_name) names,
              e.id environment_id,e.name environment,e.is_production,p.id project_id,p.name project
         FROM agent_placeholders r ${joined}
         LEFT JOIN secrets s ON s.environment_id=r.environment_id AND s.key_name=r.key_name AND s.deleted_at IS NULL
        WHERE s.id IS NULL AND NOT r.optional AND ${managed}
        GROUP BY a.id,a.name,e.id,e.name,e.is_production,p.id,p.name ORDER BY min(r.created_at) LIMIT 50`, [user]),
    db.query(
      `SELECT r.id,a.id agent_id,a.name agent,r.reason,coalesce(r.capability,r.action) wants
         FROM agent_requests r JOIN agents a ON a.id=r.agent_id AND a.state='active' AND a.expires_at>now()
        WHERE r.status='pending' AND r.expires_at>now()
          AND a.org_id IN (SELECT org_id FROM memberships WHERE user_id=$1 AND role IN ('owner','admin'))
        ORDER BY r.expires_at LIMIT 50`, [user]),
    db.one("SELECT push_notifications push FROM users WHERE id=$1", [user]),
  ]);
  return c.json({
    commands: commands.map((r) => ({ ...r, command: (r.argv as string[]).join(" ") })),
    secrets, access, push: settings?.push !== false,
  });
}
