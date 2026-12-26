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
  rows.filter((_, index) => keys[index].runnable).map((row) => ({
    name: row.name,
    box: row.sealed_value.toString("base64"),
  }));

export async function connections(
  c: Ctx,
  tx: Queryable,
  agent: Row,
  action: string,
  body: Row,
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
      !id(body.connection) ||
      typeof body.name !== "string" ||
      !/^[-a-zA-Z0-9_]{1,64}$/.test(body.name)
    )
      return invalid(c);
    const production =
      body.production === true || /^(prod|production)$/i.test(body.name);
    const row = await tx.one(
      `INSERT INTO environments(project_id,name,is_production) SELECT p.id,$3,$4 FROM agent_connections ac JOIN projects p ON p.id=ac.project_id WHERE ac.id=$1 AND ac.agent_id=$2 AND ac.create_env AND (ac.production OR NOT $4) AND p.org_id=$5 AND p.kind='cloud' ON CONFLICT DO NOTHING RETURNING id,name,is_production`,
      [body.connection, agent.id, body.name, production, agent.org_id],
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
  if (!id(body.environment)) return invalid(c);
  const environmentId = body.environment;
  const connection = await tx.one(
    "SELECT ac.*" + scope + " AND a.id=$1 AND e.id=$2",
    [agent.id, environmentId],
  );
  if (!connection) return denied(c);
  if (action === "placeholders") {
    if (
      !Array.isArray(body.keys) ||
      !body.keys.length ||
      body.keys.length > 100 ||
      !body.keys.every(
        (keyRequest: Row) =>
          typeof keyRequest?.name === "string" &&
          (keyRequest.optional === undefined || typeof keyRequest.optional === "boolean") &&
          /^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(keyRequest.name) &&
          typeof (keyRequest.description ?? "") === "string" &&
          (keyRequest.description ?? "").length <= 240 &&
          (keyRequest.how_to_get === undefined ||
            (typeof keyRequest.how_to_get === "string" && keyRequest.how_to_get.length <= 480)),
      )
    )
      return fail(c, 400, "invalid", 'Send 1–100 keys as objects, for example {"name":"DATABASE_URL"}. Names must be environment variable identifiers. Optional fields are description (240 characters), how_to_get (480 characters), and optional (boolean).');
    const recipient =
      connection.runtime && typeof body.recipient === "string"
        ? Buffer.from(body.recipient, "base64")
        : null;
    if (recipient && recipient.length !== 32 && !isPostQuantumKey(recipient)) return invalid(c);
    const fresh: string[] = [];
    for (const keyRequest of body.keys) {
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
        [connection.id, environmentId, keyRequest.name, keyRequest.description?.trim() ?? "", recipient, keyRequest.optional ?? false, keyRequest.how_to_get?.trim() ?? ""],
      );
      if ((row as Row)?.inserted) fresh.push(keyRequest.name);
    }
    await audit(environmentId);
    // Email the managers about names that still need a value. The bell shows them too.
    const where = await tx.one(
      "SELECT e.name environment,p.name project,p.id project_id FROM environments e JOIN projects p ON p.id=e.project_id WHERE e.id=$1", [environmentId]);
    const unfilled = fresh.length ? await tx.query(
      `SELECT h.key_name FROM agent_placeholders h
        LEFT JOIN secrets s ON s.environment_id=h.environment_id AND s.key_name=h.key_name AND s.deleted_at IS NULL
       WHERE h.connection_id=$1 AND h.environment_id=$2 AND s.id IS NULL AND h.key_name = ANY($3)`, [connection.id, environmentId, fresh]) : [];
    if (where && unfilled.length) {
      const names = unfilled.map((row: Row) => row.key_name);
      const managers = await managersOf(tx, where.project_id, environmentId);
      const deps = c.env.deps;
      const link = deps.config.webUrl.replace(/\/+$/, "") +
        `/dashboard/secrets?tools=requests&project=${where.project_id}&environment=${environmentId}`;
      deps.background(deps.mailer.sendMany(
        managers.filter((m: Row) => m.email_notifications !== false).map((m: Row) => ({
          to: m.email,
          subject: `${agent.name} needs secrets for ${where.project}`,
          text: `${agent.name} requested: ${names.join(", ")} (${where.project}, ${where.environment}).\n\nFill them in Envi: ${link}`,
          html: `<p>${escapeHtml(agent.name)} requested: <strong>${escapeHtml(names.join(", "))}</strong> (${escapeHtml(where.project)}, ${escapeHtml(where.environment)}).</p><p><a href="${escapeHtml(link)}">Fill them in Envi</a></p>`,
        })) ).catch(() => 0));
    }
  }
  if (action === "runtime" && connection.runtime && typeof body.recipient === "string") {
    const recipient = Buffer.from(body.recipient, "base64");
    if (recipient.length !== 32 && !isPostQuantumKey(recipient)) return invalid(c);
    // Each agent process makes its own key. Values are sealed to the newest, or an approval would never reach it.
    await tx.exec(
      `UPDATE agent_placeholders SET recipient=$3, sealed_value=NULL, version_id=NULL
        WHERE connection_id=$1 AND environment_id=$2 AND recipient IS DISTINCT FROM $3`,
      [connection.id, environmentId, recipient],
    );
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
    [connection.id, environmentId],
  );
  const keys = rows.map((row) => ({
    name: row.name,
    optional: row.optional,
    filled: row.filled,
    description: row.description,
    how_to_get: row.how_to_get,
    metadata: row.filled ? {
      last_set_at: row.last_set_at,
      last_set_by: row.last_set_by,
      last_rotated_at: row.last_rotated_at,
      rotation_interval_days: row.rotation_interval_days,
    } : null,
    runnable: !!(
      connection.runtime &&
      row.current_version &&
      row.sealed_value &&
      row.recipient?.toString("base64") === body.recipient
    ),
  }));
  if (action === "runtime") {
    if (!connection.runtime || !keys.length || keys.some((key) => !key.optional && !key.filled))
      return denied(c);
    // Approval binds to what the task runs, not its name: the wrapper sends a
    // fingerprint of the command and working tree, and secrets only move when
    // that fingerprint is allowlisted, allowed once, or newly approved.
    const secretNames = keys.filter((key) => key.filled).map((key) => key.name).sort();
    const allRunnable = keys.filter((k) => k.filled).every((k) => k.runnable);
    if (!secretNames.length) return c.json({ boxes: [] });
    const task = body.task;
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
      [environmentId],
    );
    const allowed = await tx.one(
      "SELECT * FROM agent_task_approvals WHERE connection_id=$1 AND environment_id=$2 AND task_name=$3",
      [connection.id, environmentId, task.name],
    );
    const sameSecrets = allowed &&
      JSON.stringify([...allowed.secret_names].sort()) === JSON.stringify(secretNames);
    if (allowed && allowed.fingerprint === task.fingerprint && sameSecrets && allRunnable && !where!.is_production) {
      await audit(environmentId);
      return c.json({ boxes: sealedBoxes(rows, keys) });
    }
    // "unlock": the command is always allowed, but its secrets are still sealed for an earlier session or value.
    const reason = where!.is_production ? "production"
      : !allowed ? "new"
      : allowed.fingerprint !== task.fingerprint ? "changed"
      : !sameSecrets ? "new_secret" : "unlock";
    // Expire stale open requests so a forgotten card never approves later.
    await tx.exec(
      "UPDATE agent_task_requests SET status='expired' WHERE connection_id=$1 AND environment_id=$2 AND task_name=$3 AND status IN ('pending','approved_once') AND (expires_at<=now() OR session_id IN (SELECT id FROM agent_sessions WHERE ended_at IS NOT NULL OR seen_at<=now()-interval '60 seconds'))",
      [connection.id, environmentId, task.name],
    );
    let open: Row | null | undefined = await tx.one(
      `SELECT * FROM agent_task_requests WHERE connection_id=$1 AND environment_id=$2
        AND task_name=$3 AND fingerprint=$4 AND status IN ('pending','approved_once','denied')
        ORDER BY created_at DESC LIMIT 1`,
      [connection.id, environmentId, task.name, task.fingerprint],
    );
    if (open && (JSON.stringify([...open.secret_names].sort()) !== JSON.stringify(secretNames) ||
        (open.status === "approved_once" && !allRunnable))) {
      // The secrets changed under an open card, so it no longer describes this run. Ask again.
      await tx.exec("UPDATE agent_task_requests SET status='expired' WHERE id=$1", [open.id]);
      open = null;
    }
    if (open?.status === "approved_once") {
      // Claim the single use atomically: a concurrent retry must not reuse it.
      const claimed = await tx.one(
        "UPDATE agent_task_requests SET status='consumed' WHERE id=$1 AND status='approved_once' AND expires_at>now() AND session_id IS NOT DISTINCT FROM $2::uuid RETURNING id",
        [open.id,c.req.header("X-Envi-Session") ?? null],
      );
      if (claimed) {
        await audit(environmentId);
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
        [connection.id],
      );
      if (recent!.n >= 20)
        return fail(c, 429, "limited", "Too many task approval requests recently. Answer the pending cards in Secrets first.");
      request = await tx.one(
        `INSERT INTO agent_task_requests(connection_id,environment_id,task_name,argv,fingerprint,secret_names,changed_files,reason,session_id,description)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (connection_id,environment_id,task_name,fingerprint)
           WHERE status IN ('pending','approved_once','denied') DO NOTHING
         RETURNING *`,
        [connection.id, environmentId, task.name, JSON.stringify(task.argv), task.fingerprint,
         secretNames, task.changed_files ?? [], reason, c.req.header("X-Envi-Session") ?? null, description],
      );
      if (request) {
        await tx.exec(
          "INSERT INTO agent_events(agent_id,action,target) VALUES($1,'task_approval_requested',$2)",
          [agent.id, environmentId + "/" + task.name],
        );
        const managers = await managersOf(tx, where!.project_id, environmentId);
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
          [connection.id, environmentId, task.name, task.fingerprint],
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
    runtime_allowed: connection.runtime,
    runtime_ready: connection.runtime && keys.length > 0 && keys.every((k) => k.optional || k.runnable),
    missing_required: keys.filter((k) => !k.optional && !k.filled).map((k) => k.name),
    blocked_required: keys.filter((k) => !k.optional && !k.runnable).map((k) => k.name),
    inventory: keys.length ? "agent_requests" : "no_requests_declared",
  });
}

export async function pending(c: Ctx) {
  const environmentId = param(c, "id"),
    user = c.get("userId"),
    deps = c.env.deps;
  if (!id(environmentId) || !user || c.get("userPermission")) return denied(c);
  try {
    await allow(deps.db, user, environmentId, "write");
  } catch {
    return denied(c);
  }
  const rows = await deps.db.query(
    `SELECT h.id,h.key_name,h.description,${guideField} AS how_to_get,${optionalField} AS optional,a.name agent,ac.runtime AND h.recipient IS NOT NULL runtime,s.id IS NOT NULL filled,
 coalesce(h.version_id=s.current_version_id AND h.sealed_value IS NOT NULL,false) authorized
 FROM agent_placeholders h JOIN agent_connections ac ON ac.id=h.connection_id JOIN agents a ON a.id=ac.agent_id JOIN environments e ON e.id=h.environment_id AND e.project_id=ac.project_id JOIN projects p ON p.id=e.project_id AND p.org_id=a.org_id
 LEFT JOIN secrets s ON s.environment_id=h.environment_id AND s.key_name=h.key_name AND s.deleted_at IS NULL
 WHERE e.id=$1 AND a.state='active' AND a.expires_at>now() AND (NOT e.is_production OR ac.production) ORDER BY optional,h.created_at`,
    [environmentId],
  );
  return c.json(rows);
}

export async function fill(c: Ctx) {
  const environmentId = param(c, "id"),
    user = c.get("userId"),
    deps = c.env.deps;
  const body = await c.req.json().catch(() => null);
  if (!id(environmentId) || !id(body?.id) || !user || c.get("userPermission"))
    return denied(c);
  try {
    await allow(deps.db, user, environmentId, "manage");
    if (body.dismiss === true) {
      await deps.db.exec(
        "DELETE FROM agent_placeholders WHERE id=$1 AND environment_id=$2",
        [body.id, environmentId],
      );
      return c.json({ ok: true });
    }
    const cipher = await cipherFor(
      deps,
      whoOf(c),
      { kind: "environment", id: environmentId },
      true,
    );
    return await deps.db.transaction(async (tx) => {
      const placeholder = await tx.one(
        `SELECT h.*,a.id agent,ac.runtime,e.encryption,e.key_version FROM agent_placeholders h JOIN agent_connections ac ON ac.id=h.connection_id JOIN agents a ON a.id=ac.agent_id JOIN environments e ON e.id=h.environment_id AND e.project_id=ac.project_id JOIN projects p ON p.id=e.project_id AND p.org_id=a.org_id WHERE h.id=$1 AND e.id=$2 AND a.state='active' AND a.expires_at>now() AND (NOT e.is_production OR ac.production) FOR UPDATE OF a,ac,e,h`,
        [body.id, environmentId],
      );
      if (
        !placeholder ||
        cipher.mark !==
          markOf({ encryption: placeholder.encryption, key_version: placeholder.key_version })
      )
        return denied(c);
      await allow(tx, user, environmentId, "manage");
      const current = await tx.one(
        "SELECT 1 FROM secrets s WHERE s.environment_id=$1 AND s.key_name=$2 AND s.deleted_at IS NULL",
        [environmentId, placeholder.key_name],
      );
      if (current)
        return fail(c, 409, "changed", "Refresh secrets and try again");
      const value = body.value;
      if (typeof value !== "string" || !value || checkSecretMap({ [placeholder.key_name]: value }))
        return invalid(c);
      await tx.exec("UPDATE environments SET revision=revision+1 WHERE id=$1", [environmentId]);
      await writeVersion(tx, cipher, user, environmentId, placeholder.key_name, value);
      await tx.exec(
        "INSERT INTO agent_events(agent_id,actor_id,action,target) VALUES($1,$2,$3,$4)",
        [placeholder.agent, user, "filled", environmentId + "/" + placeholder.key_name],
      );
      return c.json({ ok: true });
    });
  } catch {
    return fail(c, 409, "unavailable", "Unlock the environment and retry");
  }
}

export async function taskApprovals(c: Ctx) {
  const environmentId = param(c, "id"),
    user = c.get("userId"),
    deps = c.env.deps;
  if (!id(environmentId) || !user || c.get("userPermission")) return denied(c);
  try {
    await allow(deps.db, user, environmentId, "write");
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
    [environmentId],
  );
  const allowedRows = await deps.db.query(
    `SELECT t.id,a.name agent,t.task_name,t.argv,t.fingerprint,t.secret_names,t.description,
            t.approved_by,t.created_at,t.updated_at
       FROM agent_task_approvals t
       JOIN agent_connections ac ON ac.id=t.connection_id
       JOIN agents a ON a.id=ac.agent_id
      WHERE t.environment_id=$1 ORDER BY t.task_name`,
    [environmentId],
  );
  const shape = (row: Row) => ({ ...row, command: (row.argv as string[]).join(" ") });
  return c.json({ pending: pendingRows.map(shape), allowed: allowedRows.map(shape) });
}

// decideTaskApproval answers a card: once, always (store the fingerprint),
// deny (remembered for that fingerprint), or revoke an allowlist entry.
export async function decideTaskApproval(c: Ctx) {
  const environmentId = param(c, "id"),
    user = c.get("userId"),
    deps = c.env.deps;
  const body = await c.req.json().catch(() => null);
  if (!id(environmentId) || !id(body?.id) || !user || c.get("userPermission") ||
      !["once", "always", "deny", "revoke"].includes(body?.decision))
    return denied(c);
  try {
    await allow(deps.db, user, environmentId, "manage");
  } catch {
    return denied(c);
  }
  return deps.db.transaction(async (tx) => {
    await allow(tx, user, environmentId, "manage");
    if (body.decision === "revoke") {
      const gone = await tx.one(
        "DELETE FROM agent_task_approvals WHERE id=$1 AND environment_id=$2 RETURNING connection_id,task_name",
        [body.id, environmentId],
      );
      if (!gone) return denied(c);
      const agent = await tx.one(
        "SELECT agent_id FROM agent_connections WHERE id=$1", [gone.connection_id]);
      await tx.exec(
        "INSERT INTO agent_events(agent_id,actor_id,action,target) VALUES($1,$2,'task_approval_revoked',$3)",
        [agent!.agent_id, user, environmentId + "/" + gone.task_name],
      );
      return c.json({ ok: true });
    }
    const taskRequest = await tx.one(
      `SELECT r.*,ac.agent_id,(SELECT is_production FROM environments WHERE id=r.environment_id) AS production FROM agent_task_requests r
         JOIN agent_connections ac ON ac.id=r.connection_id
        WHERE r.id=$1 AND r.environment_id=$2 AND r.status='pending' AND r.expires_at>now()
          AND (r.session_id IS NULL OR EXISTS (SELECT 1 FROM agent_sessions s WHERE s.id=r.session_id AND s.agent_id=ac.agent_id AND s.ended_at IS NULL AND s.seen_at>now()-interval '60 seconds'))
          AND EXISTS (SELECT 1 FROM agents a JOIN environments e ON e.id=r.environment_id
            WHERE a.id=ac.agent_id AND a.state='active' AND a.expires_at>now()
            AND e.project_id=ac.project_id AND (NOT e.is_production OR ac.production)) AND ac.runtime
        FOR UPDATE OF r`,
      [body.id, environmentId],
    );
    if (!taskRequest) return fail(c, 409, "changed", "This request was already answered or expired. Refresh Secrets.");
    if (taskRequest.production && body.decision === "always") return invalid(c);
    // Unlocking relies on an earlier "always allow", so it must still stand.
    const unlock = taskRequest.reason === "unlock" && body.decision !== "deny";
    if (unlock && !(await tx.one(
      "SELECT 1 FROM agent_task_approvals WHERE connection_id=$1 AND environment_id=$2 AND task_name=$3 AND fingerprint=$4 FOR SHARE",
      [taskRequest.connection_id, environmentId, taskRequest.task_name, taskRequest.fingerprint])))
      return fail(c, 409, "changed", "This command is no longer always allowed. Run it again to ask afresh.");
    // Seal first: an approval that cannot seal must not be recorded, or the
    // agent loops on a burned allow-once with no prompt to answer.
    let sealed: { id: string; box: Buffer; version: string }[] = [];
    if (body.decision !== "deny") {
      const cipher = await cipherFor(deps, whoOf(c), { kind: "environment", id: environmentId }, true).catch(() => null);
      if (!cipher) return fail(c, 409, "unavailable", "Unlock the environment and retry");
      const holders = await tx.query(
        `SELECT h.id,h.key_name,h.recipient,v.ciphertext,s.current_version_id
           FROM agent_placeholders h
           JOIN secrets s ON s.environment_id=h.environment_id AND s.key_name=h.key_name AND s.deleted_at IS NULL
           JOIN secret_versions v ON v.id=s.current_version_id
          WHERE h.connection_id=$1 AND h.environment_id=$2 AND h.key_name = ANY($3) AND h.recipient IS NOT NULL`,
        [taskRequest.connection_id, environmentId, taskRequest.secret_names],
      );
      if (holders.length !== taskRequest.secret_names.length)
        return fail(c, 409, "changed", "Some requested secrets are no longer filled. Refresh and try again.");
      for (const holder of holders) {
        const value = await cipher.open(holder.ciphertext, secretBound(environmentId, holder.key_name)).catch(() => null);
        if (typeof value !== "string")
          return fail(c, 409, "unavailable", "Unlock the environment and retry");
        sealed.push({ id: holder.id, version: holder.current_version_id,
          box: Buffer.from(await seal(holder.recipient, new TextEncoder().encode(value), secretBound(environmentId, holder.key_name))) });
      }
    }
    const status = body.decision === "once" && !unlock ? "approved_once"
      : body.decision !== "deny" ? "approved_always" : "denied";
    await tx.exec(
      "UPDATE agent_task_requests SET status=$2,decided_by=$3,decided_at=now() WHERE id=$1",
      [taskRequest.id, status, user],
    );
    if (body.decision === "always")
      await tx.exec(
        `INSERT INTO agent_task_approvals(connection_id,environment_id,task_name,argv,fingerprint,secret_names,approved_by,description)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT(connection_id,environment_id,task_name) DO UPDATE SET
           argv=excluded.argv,fingerprint=excluded.fingerprint,
           secret_names=excluded.secret_names,approved_by=excluded.approved_by,description=excluded.description,updated_at=now()`,
        [taskRequest.connection_id, environmentId, taskRequest.task_name, JSON.stringify(taskRequest.argv), taskRequest.fingerprint, taskRequest.secret_names, user, taskRequest.description ?? ""],
      );
    for (const sealedValue of sealed)
      await tx.exec("UPDATE agent_placeholders SET sealed_value=$2,version_id=$3 WHERE id=$1", [sealedValue.id, sealedValue.box, sealedValue.version]);
    await tx.exec(
      "INSERT INTO agent_events(agent_id,actor_id,action,target) VALUES($1,$2,$3,$4)",
      [taskRequest.agent_id, user, "task_" + status, environmentId + "/" + taskRequest.task_name],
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
    commands: commands.map((row) => ({ ...row, command: (row.argv as string[]).join(" ") })),
    secrets, access, push: settings?.push !== false,
  });
}
