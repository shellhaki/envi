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

  return db.query<AuditEvent>(
    `SELECT a.action, a.target_type, COALESCE(a.target_id::text, '') AS target_id,
            COALESCE(u.email, '') AS actor, a.created_at, a.metadata
       FROM audit_events a
       LEFT JOIN users u ON u.id = a.actor_id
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
