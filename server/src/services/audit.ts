// The audit log of who did what to which secret, per organization.

import type { Db } from "../db";
import { Forbidden } from "../errors";

export type AuditEvent = {
  action: string;
  target_type: string;
  target_id: string;
  actor: string; // email of the user; empty for a service token
  created_at: Date;
  metadata: unknown;
  // The project (and environment, when the target has one) the event belongs
  // to, resolved from the target; null when it cannot be resolved, e.g. the
  // project was deleted or the target is not project-scoped.
  project_id: string | null;
  project_name: string | null;
  environment_name: string | null;
};

// listEvents returns the organization's latest 200 events. Only owners and admins may read it.
export async function listEvents(db: Db, userId: string, orgId: string): Promise<AuditEvent[]> {
  const admin = await db
    .one(
      `SELECT EXISTS (
         SELECT 1 FROM memberships WHERE user_id = $1 AND org_id = $2 AND role IN ('owner', 'admin')
       ) AS ok`,
      [userId, orgId],
    )
    .catch(() => undefined);
  if (!admin?.ok) throw new Forbidden();

  // Resolve the owning project/environment from the target: a project target
  // is the project itself, an environment or secret target reaches it through
  // the environment, and a service_identity read carries its environment in
  // metadata. The uuid guard keeps a malformed metadata value from failing
  // the whole list; it just resolves to null.
  return db.query<AuditEvent>(
    `SELECT a.action, a.target_type, COALESCE(a.target_id::text, '') AS target_id,
            COALESCE(u.email, '') AS actor, a.created_at, a.metadata,
            p.id::text AS project_id, p.name AS project_name,
            e.name AS environment_name
       FROM audit_events a
       LEFT JOIN users u ON u.id = a.actor_id
       LEFT JOIN secrets s ON a.target_type = 'secret' AND s.id = a.target_id
       LEFT JOIN environments e ON e.id = CASE
         WHEN a.target_type = 'environment' THEN a.target_id
         WHEN a.target_type = 'secret' THEN s.environment_id
         WHEN a.target_type = 'service_identity'
              AND a.metadata->>'environment_id' ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
           THEN (a.metadata->>'environment_id')::uuid
       END
       LEFT JOIN projects p
         ON p.org_id = a.org_id
        AND p.id = CASE WHEN a.target_type = 'project' THEN a.target_id ELSE e.project_id END
      WHERE a.org_id = $1
      ORDER BY a.created_at DESC
      LIMIT 200`,
    [orgId],
  );
}

// Resolve the organization through the project. Keep the same owner/admin
// requirement as the workspace log, including for production environments.
export async function listProjectEvents(db: Db, userId: string, projectId: string): Promise<AuditEvent[]> {
  const project = await db.one(
    `SELECT p.org_id FROM projects p JOIN memberships m ON m.org_id = p.org_id
     WHERE p.id = $1 AND m.user_id = $2 AND m.role IN ('owner', 'admin')`,
    [projectId, userId],
  );
  if (!project) throw new Forbidden();

  return db.query<AuditEvent>(
    `WITH envs AS (SELECT id FROM environments WHERE project_id = $2)
     SELECT a.action, a.target_type, COALESCE(a.target_id::text, '') AS target_id,
            COALESCE(u.email, '') AS actor, a.created_at, a.metadata
       FROM audit_events a
       LEFT JOIN users u ON u.id = a.actor_id
      WHERE a.org_id = $1 AND (
        (a.target_type = 'project' AND a.target_id = $2)
        OR (a.target_type = 'environment' AND a.target_id IN (SELECT id FROM envs))
        OR (a.target_type = 'secret' AND a.target_id IN
          (SELECT id FROM secrets WHERE environment_id IN (SELECT id FROM envs)))
        OR (a.target_type = 'service_identity' AND a.metadata->>'environment_id' IN
          (SELECT id::text FROM envs))
      )
      ORDER BY a.created_at DESC, a.id DESC
      LIMIT 100`,
    [project.org_id, projectId],
  );
}
