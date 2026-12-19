// Append and list agency events using a fixed set of non-secret metadata.
import type { Queryable } from "../db";

type Activity =
  | { action: "published"; website: string; revision: number }
  | { action: "invite_sent" | "invite_revoked"; website: string; contact: string }
  | { action: "login_shared" | "login_unshared" | "login_reveal" | "login_copy"; website: string; contact: string; login: string };

export function recordActivity(db: Queryable, event: Activity) {
  return db.exec(
    `INSERT INTO vault_activity (website_id, action, contact_email, login_id, revision)
     VALUES ($1, $2, $3, $4, $5)`,
    [event.website, event.action, "contact" in event ? event.contact : null,
      "login" in event ? event.login : null, "revision" in event ? event.revision : null],
  );
}

const PAGE_SIZE = 50;

export async function listActivity(db: Queryable, owner: string, before: string | null) {
  const rows = await db.query<{ id: string }>(
    `SELECT a.id::text AS id, a.website_id, w.client_id, w.name AS website_name, c.name AS client_name,
        a.action, a.contact_email, l.label AS login_label, a.revision, a.occurred_at
     FROM vault_activity a
     JOIN vault_websites w ON w.id = a.website_id
     JOIN vault_clients c ON c.id = w.client_id
     LEFT JOIN vault_sample_logins l ON l.id = a.login_id AND l.website_id = a.website_id
     WHERE c.owner_id = $1 AND ($2::bigint IS NULL OR a.id < $2::bigint)
     ORDER BY a.id DESC LIMIT $3`,
    [owner, before, PAGE_SIZE + 1],
  );
  const events = rows.slice(0, PAGE_SIZE);
  return { events, next_before: rows.length > PAGE_SIZE ? events[PAGE_SIZE - 1].id : null };
}
