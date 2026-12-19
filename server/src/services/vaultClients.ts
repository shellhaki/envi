// Store agency client and website details in the signed-in person's Vault workspace.
import type { Db, Queryable } from "../db";
import { recordActivity } from "./vaultActivity";

export type ClientInput = { name: string; contact_name: string; contact_email: string };
export type WebsiteInput = {
  name: string; domain: string; live_url: string; admin_url: string;
  renewal_date: string; support_email: string;
};

const websiteFields = "id, name, domain, live_url, admin_url, renewal_date, support_email";

export async function listClients(db: Queryable, ownerId: string) {
  return db.query(
    `SELECT c.id, c.name, c.contact_name, c.contact_email,
       COALESCE(s.sites, '[]'::jsonb) AS sites
     FROM vault_clients c
     LEFT JOIN LATERAL (
       SELECT jsonb_agg(to_jsonb(site) ORDER BY site.name, site.id) AS sites
       FROM (SELECT ${websiteFields} FROM vault_websites WHERE client_id = c.id) site
     ) s ON true
     WHERE c.owner_id = $1
     ORDER BY lower(c.name), c.id`,
    [ownerId],
  );
}

export async function addClient(db: Queryable, ownerId: string, input: ClientInput) {
  return db.one(
    `INSERT INTO vault_clients (owner_id, name, contact_name, contact_email)
     VALUES ($1, $2, $3, $4) RETURNING id, name, contact_name, contact_email`,
    [ownerId, input.name, input.contact_name, input.contact_email],
  );
}

export async function addWebsite(db: Queryable, ownerId: string, clientId: string, input: WebsiteInput) {
  return db.one(
    `INSERT INTO vault_websites (client_id, name, domain, live_url, admin_url, renewal_date, support_email)
     SELECT id, $3, $4, $5, $6, NULLIF($7, '')::date, $8
     FROM vault_clients WHERE id = $1 AND owner_id = $2
     RETURNING ${websiteFields}`,
    [clientId, ownerId, input.name, input.domain, input.live_url, input.admin_url, input.renewal_date, input.support_email],
  );
}

export async function websiteDetail(db: Queryable, ownerId: string, id: string) {
  return db.one(
    `SELECT w.id, w.client_id, c.name AS client_name, w.name, w.domain, w.live_url, w.admin_url,
       w.renewal_date, w.support_email, w.revision,
       CASE WHEN p.website_id IS NOT NULL THEN jsonb_build_object(
         'revision', p.revision, 'published_at', p.published_at, 'snapshot', p.snapshot
       ) END AS publication
     FROM vault_websites w JOIN vault_clients c ON c.id = w.client_id
     LEFT JOIN vault_website_publications p ON p.website_id = w.id
     WHERE w.id = $1 AND c.owner_id = $2`,
    [id, ownerId],
  );
}

async function lockWebsite(db: Queryable, ownerId: string, id: string, revision: number) {
  const current = await db.one(
    `SELECT w.revision FROM vault_websites w JOIN vault_clients c ON c.id = w.client_id
     WHERE w.id = $1 AND c.owner_id = $2 FOR UPDATE OF w`,
    [id, ownerId],
  );
  if (!current) return "missing";
  return current.revision === revision ? "ok" : "stale";
}

export async function updateWebsite(db: Db, ownerId: string, id: string, revision: number, input: WebsiteInput) {
  return db.transaction(async tx => {
    const locked = await lockWebsite(tx, ownerId, id, revision);
    if (locked !== "ok") return locked;
    await tx.exec(
      `UPDATE vault_websites SET name = $2, domain = $3, live_url = $4, admin_url = $5,
       renewal_date = NULLIF($6, '')::date, support_email = $7, revision = revision + 1
       WHERE id = $1`,
      [id, input.name, input.domain, input.live_url, input.admin_url, input.renewal_date, input.support_email],
    );
    return websiteDetail(tx, ownerId, id);
  });
}

export async function publishWebsite(db: Db, ownerId: string, id: string, revision: number) {
  return db.transaction(async tx => {
    const locked = await lockWebsite(tx, ownerId, id, revision);
    if (locked !== "ok") return locked;
    // Only portal fields are copied. Contacts, private workspace data and
    // any future draft fields stay outside this explicit projection.
    const applied = await tx.exec(
      `INSERT INTO vault_website_publications (website_id, revision, snapshot)
       SELECT w.id, w.revision, jsonb_build_object(
         'client_name', c.name, 'name', w.name, 'domain', w.domain,
         'live_url', w.live_url, 'admin_url', w.admin_url,
         'renewal_date', w.renewal_date, 'support_email', w.support_email
       )
       FROM vault_websites w JOIN vault_clients c ON c.id = w.client_id WHERE w.id = $1
       ON CONFLICT (website_id) DO UPDATE SET revision = EXCLUDED.revision,
         snapshot = EXCLUDED.snapshot, published_at = now()
       WHERE vault_website_publications.revision <> EXCLUDED.revision`,
      [id],
    );
    if (applied) await recordActivity(tx, { action: "published", website: id, revision });
    return websiteDetail(tx, ownerId, id);
  });
}
