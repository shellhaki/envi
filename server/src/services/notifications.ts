// Who to tell when an agent needs something: the people who manage that project or environment.
// As everywhere, a grant without an environment doesn't cover production.
import type { Queryable } from "../db";

export async function managersOf(db: Queryable, projectId: string, environmentId: string) {
  return db.query(
    `SELECT DISTINCT u.id,u.email,u.email_notifications FROM users u
      WHERE u.id IN (SELECT m.user_id FROM memberships m JOIN projects p ON p.org_id=m.org_id
                      WHERE p.id=$1 AND m.role IN ('owner','admin')
                     UNION SELECT g.subject_user_id FROM active_access_grants g
                      WHERE g.project_id=$1 AND g.permission='manage'
                        AND (g.environment_id=$2 OR (g.environment_id IS NULL
                          AND EXISTS (SELECT 1 FROM environments e WHERE e.id=$2 AND NOT e.is_production))))`,
    [projectId, environmentId],
  );
}
