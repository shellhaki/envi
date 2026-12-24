// In-app notifications behind the bell: agent secret requests and command
// approvals reach project managers without navigating into a project.
import type { Queryable } from "../db";

export type Notice = {
  kind: "secret_request" | "task_approval" | "agent_request";
  title: string;
  body: string;
  projectId: string;
  environmentId: string;
  agentId: string;
  requestId?: string | null;
};

// managersOf lists the people who can answer for a project environment.
export async function managersOf(tx: Queryable, projectId: string, environmentId: string) {
  return tx.query(
    `SELECT DISTINCT u.id,u.email,
       COALESCE((to_jsonb(u)->>'email_notifications')::boolean,true) email_notifications,
       COALESCE((to_jsonb(u)->>'push_notifications')::boolean,true) push_notifications
       FROM users u
      WHERE u.id IN (SELECT m.user_id FROM memberships m JOIN projects p ON p.org_id=m.org_id
                      WHERE p.id=$1 AND m.role IN ('owner','admin')
                     UNION SELECT g.subject_user_id FROM active_access_grants g
                      WHERE g.project_id=$1 AND g.permission='manage'
                        AND (g.environment_id IS NULL OR g.environment_id=$2))`,
    [projectId, environmentId],
  );
}

// notifyManagers writes one bell notification per manager and returns them
// so the caller can also email those who left email notifications on.
export async function notifyManagers(tx: Queryable, notice: Notice) {
  const managers = await managersOf(tx, notice.projectId, notice.environmentId);
  for (const m of managers)
    await tx.exec(
      `INSERT INTO notifications(user_id,kind,title,body,project_id,environment_id,agent_id,request_id)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
      [m.id, notice.kind, notice.title, notice.body, notice.projectId,
       notice.environmentId, notice.agentId, notice.requestId ?? null],
    ).catch(() => 0); // pre-051 database: bell arrives with the migration
  return managers;
}
