// Append and query a fixed set of Business activity metadata without storing item contents.
import type { Queryable } from "../db";
import { catalog, type Permission } from "./vaultBusiness";

type Event =
  | { action: "invite_sent" | "invite_canceled"; contact: string }
  | { action: "invite_accepted" | "offboarded"; person: string }
  | { action: "group_created"; group: string }
  | { action: "group_joined" | "group_left"; group: string; person: string }
  | { action: "access_granted" | "access_revoked"; vault: string; permission: Permission; group: string | null; person: string | null }
  | { action: "login_reveal"; vault: string; item: string };

export function recordBusinessActivity(db: Queryable, company: string, actor: string, event: Event) {
  return db.exec(
    `INSERT INTO vault_business_activity
       (company_id, actor_id, action, contact_email, person_id, group_id, vault_id, item_id, permission)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [company, actor, event.action,
      "contact" in event ? event.contact : null, "person" in event ? event.person : null,
      "group" in event ? event.group : null, "vault" in event ? event.vault : null,
      "item" in event ? event.item : null, "permission" in event ? event.permission : null],
  );
}

const limit = 50;

export async function listBusinessActivity(db: Queryable, company: string, before: string | null) {
  const rows = await db.query<{ id: string; sample_key: string | null }>(
    `SELECT a.id::text AS id, a.action, a.occurred_at, actor.email AS actor_email,
       COALESCE(a.contact_email, person.email) AS contact_email,
       g.name AS group_name, v.name AS vault_name, v.id AS vault_id, a.permission, i.sample_key
     FROM vault_business_activity a
     LEFT JOIN users actor ON actor.id = a.actor_id
     LEFT JOIN users person ON person.id = a.person_id
     LEFT JOIN vault_business_groups g ON g.company_id = a.company_id AND g.id = a.group_id
     LEFT JOIN vault_business_vaults v ON v.company_id = a.company_id AND v.id = a.vault_id
     LEFT JOIN vault_business_items i ON i.vault_id = v.id AND i.id = a.item_id
     WHERE a.company_id = $1 AND ($2::bigint IS NULL OR a.id < $2::bigint)
     ORDER BY a.id DESC LIMIT $3`,
    [company, before, limit + 1],
  );
  const events = rows.slice(0, limit).map(({ sample_key, ...event }) => ({
    ...event, item_title: catalog.find(sample => sample.key === sample_key)?.title ?? null,
  }));
  return { events, next_before: rows.length > limit ? events[limit - 1].id : null };
}
