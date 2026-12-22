// Access requests: someone with a project's envi.toml but no access asks its managers, who approve or deny it.

import type { Queryable } from "../db";
import type { Deps } from "../deps";
import { accessApprovedEmail, accessRequestEmail } from "../emails/accessRequest";
import { Conflict, Forbidden, Invalid, NotFound, RateLimited } from "../errors";
import * as billing from "./billing";
import { validAccessMinutes } from "./access";
import { canManage, orgOf } from "./invitations";

const REQUESTS_PER_HOUR = 10;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type AccessRequest = {
  id: string;
  project_id: string;
  project_name: string;
  environment_id: string;
  environment_name: string;
  email: string;
  created_at: Date;
};

// requestAccess files a request and emails the project's managers. Asking again while one is open
// returns the open one and sends nothing.
export async function requestAccess(deps: Deps, userId: string, projectId: string, envId: string): Promise<{ id: string; created: boolean }> {
  const { db } = deps;
  if (!UUID.test(projectId)) throw new NotFound();
  const project = await db.one(`SELECT id, name, org_id FROM projects WHERE id = $1`, [projectId]);
  if (!project) throw new NotFound();
  // An environment that isn't this project's is ignored rather than refused: the request still makes sense.
  const env = UUID.test(envId)
    ? await db.one(`SELECT id, is_production FROM environments WHERE id = $1 AND project_id = $2`, [envId, projectId])
    : undefined;

  // Only refuse when the user already satisfies allow()-equivalent read access for the requested
  // environment: a plain member has no production access, and a grant for another environment
  // does not cover this one, so either may still request it. With no environment requested,
  // project access (membership or any grant) is the test, as before.
  let hasAccess: boolean;
  if (env) {
    const access = await db.one(
      `SELECT (EXISTS (SELECT 1 FROM active_access_grants g WHERE g.subject_user_id = $3 AND g.project_id = $2 AND (g.environment_id = $4 OR (g.environment_id IS NULL AND NOT $5::boolean)))
            OR EXISTS (SELECT 1 FROM memberships m WHERE m.org_id = $1 AND m.user_id = $3 AND (NOT $5::boolean OR m.role IN ('owner', 'admin')))) AS ok`,
      [project.org_id, projectId, userId, env.id, env.is_production],
    );
    hasAccess = Boolean(access!.ok);
  } else {
    const access = await db.one(
      `SELECT (EXISTS (SELECT 1 FROM memberships WHERE org_id = $1 AND user_id = $3)
            OR EXISTS (SELECT 1 FROM active_access_grants WHERE project_id = $2 AND subject_user_id = $3)) AS ok`,
      [project.org_id, projectId, userId],
    );
    hasAccess = Boolean(access!.ok);
  }
  if (hasAccess) throw new Conflict("you already have access to this project");

  const recent = await db.one(
    `SELECT count(*) FILTER (WHERE created_at > now() - interval '1 hour') AS asked,
            count(*) FILTER (WHERE project_id = $2 AND status = 'denied' AND decided_at > now() - interval '1 day') AS denied
       FROM access_requests WHERE user_id = $1`,
    [userId, projectId],
  );
  if (recent!.denied > 0) throw new RateLimited("your last request for this project was declined; ask its owner directly");

  const open = await db.one(`SELECT id FROM access_requests WHERE project_id = $1 AND user_id = $2 AND status = 'pending'`, [projectId, userId]);
  if (open) return { id: open.id, created: false };
  if (recent!.asked >= REQUESTS_PER_HOUR) throw new RateLimited("too many access requests recently; try again later");

  const row = await db.one(
    `INSERT INTO access_requests (project_id, environment_id, user_id) VALUES ($1, $2, $3)
     ON CONFLICT (project_id, user_id) WHERE status = 'pending' DO NOTHING
     RETURNING id`,
    [projectId, env?.id ?? null, userId],
  );
  if (!row) {
    // Another request from the same person landed first.
    const again = await db.one(`SELECT id FROM access_requests WHERE project_id = $1 AND user_id = $2 AND status = 'pending'`, [projectId, userId]);
    return { id: again!.id, created: false };
  }
  await notifyManagers(deps, row.id);
  return { id: row.id, created: true };
}

// listRequests returns the open requests on every project the user can manage, oldest first.
export async function listRequests(deps: Deps, userId: string): Promise<AccessRequest[]> {
  return deps.db.query<AccessRequest>(
    `SELECT r.id::text AS id, p.id::text AS project_id, p.name AS project_name,
            COALESCE(e.id::text, '') AS environment_id, COALESCE(e.name, '') AS environment_name,
            u.email, r.created_at
       FROM access_requests r
       JOIN projects p ON p.id = r.project_id
       JOIN users u ON u.id = r.user_id
       LEFT JOIN environments e ON e.id = r.environment_id
      WHERE r.status = 'pending'
        AND (EXISTS (SELECT 1 FROM memberships m WHERE m.org_id = p.org_id AND m.user_id = $1 AND m.role IN ('owner', 'admin'))
          OR EXISTS (SELECT 1 FROM active_access_grants g WHERE g.project_id = p.id AND g.subject_user_id = $1 AND g.permission = 'manage' AND (g.environment_id = r.environment_id OR (g.environment_id IS NULL AND NOT COALESCE((SELECT is_production FROM environments WHERE id = r.environment_id), false)))))
      ORDER BY r.created_at`,
    [userId],
  );
}

// approveRequest gives the requester a grant: on the environment chosen, else the one they asked about,
// else every non-production environment.
export async function approveRequest(
  deps: Deps, userId: string, requestId: string, permission: string, envId: string, accessMinutes: number | null = null,
): Promise<void> {
  if (!["read", "write", "manage"].includes(permission)) throw new Invalid("invalid permission");
  if (!validAccessMinutes(accessMinutes)) throw new Invalid("access_minutes must be 1–525600 whole minutes or null");
  const decided = await decide(deps, userId, requestId, "approved", async (tx, r) => {
    const target = envId || r.environment_id || "";
    if (!(await canManage(tx, r.project_id, userId, target, true))) throw new Forbidden();
    const paused = await tx.one(
      "SELECT 1 FROM project_collaborator_pauses WHERE project_id = $1 AND user_id = $2",
      [r.project_id, r.user_id],
    );
    if (paused) throw new Invalid("resume this collaborator’s project access before approving");
    let orgId = "";
    if (deps.paystack) {
      orgId = await orgOf(tx, r.project_id);
      await billing.allowNewPerson(deps, orgId, r.email);
    }
    const params = [r.user_id, r.project_id, target, permission, accessMinutes];
    const renewed = await tx.exec(
      `UPDATE access_grants SET expires_at = statement_timestamp() + make_interval(mins => $5::integer)
        WHERE subject_user_id = $1 AND project_id = $2 AND environment_id IS NOT DISTINCT FROM NULLIF($3, '')::uuid
          AND permission = $4 AND expires_at <= statement_timestamp()`,
      params,
    );
    if (!renewed) {
      await tx.exec(
        `INSERT INTO access_grants (subject_user_id, project_id, environment_id, permission, expires_at)
         VALUES ($1, $2, NULLIF($3, '')::uuid, $4, statement_timestamp() + make_interval(mins => $5::integer))
         ON CONFLICT DO NOTHING`,
        params,
      );
    }
    return orgId;
  });
  if (deps.paystack) {
    await billing.recordPerson(deps, decided.orgId, decided.user_id).catch((err) => {
      console.error(`billing: recording ${decided.user_id} in ${decided.orgId}: ${err.message}`); // the hourly sweep catches it anyway
    });
  }
  try {
    await deps.mailer.send(accessApprovedEmail(decided.email, decided.project_name, permission));
  } catch (err) {
    console.error(`access approval email failed: ${(err as Error).message}`); // the grant exists either way
  }
}

export async function denyRequest(deps: Deps, userId: string, requestId: string): Promise<void> {
  await decide(deps, userId, requestId, "denied", async (tx, r) => {
    if (!(await canManage(tx, r.project_id, userId, r.environment_id || ""))) throw new Forbidden();
    return "";
  });
}

type Pending = { id: string; project_id: string; project_name: string; environment_id: string | null; user_id: string; email: string };

// decide locks an open request, runs the check (and grant) inside the transaction, then closes it.
async function decide(
  deps: Deps, userId: string, requestId: string, status: "approved" | "denied",
  act: (tx: Queryable, r: Pending) => Promise<string>,
): Promise<Pending & { orgId: string }> {
  if (!UUID.test(requestId)) throw new NotFound();
  return deps.db.transaction(async (tx) => {
    const r = await tx.one<Pending>(
      `SELECT r.id, r.project_id, p.name AS project_name, r.environment_id::text AS environment_id, r.user_id, u.email
         FROM access_requests r JOIN projects p ON p.id = r.project_id JOIN users u ON u.id = r.user_id
        WHERE r.id = $1 AND r.status = 'pending'
          FOR UPDATE OF r`,
      [requestId],
    );
    if (!r) throw new NotFound();
    const orgId = await act(tx, r);
    await tx.exec(`UPDATE access_requests SET status = $2, decided_by = $3, decided_at = now() WHERE id = $1`, [requestId, status, userId]);
    return { ...r, orgId };
  });
}

async function notifyManagers(deps: Deps, requestId: string) {
  const r = await deps.db.one(
    `SELECT p.id AS project_id, p.name AS project_name, r.environment_id::text AS environment_id, COALESCE(e.name, '') AS environment_name, u.email
       FROM access_requests r JOIN projects p ON p.id = r.project_id JOIN users u ON u.id = r.user_id
       LEFT JOIN environments e ON e.id = r.environment_id
      WHERE r.id = $1`,
    [requestId],
  );
  const managers = await deps.db.query(
    `SELECT DISTINCT u.email FROM users u
      WHERE u.id IN (SELECT m.user_id FROM memberships m JOIN projects p ON p.org_id = m.org_id WHERE p.id = $1 AND m.role IN ('owner', 'admin')
                     UNION SELECT g.subject_user_id FROM active_access_grants g WHERE g.project_id = $1 AND g.permission = 'manage' AND (g.environment_id = NULLIF($2::text, '')::uuid OR (g.environment_id IS NULL AND NOT COALESCE((SELECT is_production FROM environments WHERE id = NULLIF($2::text, '')::uuid), false))))`,
    [r!.project_id, r!.environment_id ?? ""],
  );
  const failed = await deps.mailer
    .sendMany(managers.map((m) => accessRequestEmail(m.email, r!.email, r!.project_name, r!.environment_name, deps.config.webUrl)))
    .catch(() => managers.length);
  if (failed > 0) console.error(`access request ${requestId}: ${failed} email(s) failed`); // the request shows in the dashboard either way
}
