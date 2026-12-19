// Scope company-owned sample vaults to their owner, staff memberships and explicit vault grants.
import type { Db, Queryable } from "../db";

export type Permission = "view" | "edit" | "manage";
export type Company = { id: string; name: string; owner: boolean };
export type Access = { view: boolean; edit: boolean; manage: boolean };

const samples = {
  supplier: { title: "Supplier portal", kind: "login", username: "operations@supplier.example",
    website: "https://supplier.example", password: "Fictional-Supplier-Only!", note: "Example supplier account." },
  close: { title: "Month-end checklist", kind: "note",
    note: "Review the fictional supplier invoices and reconcile the example operations ledger." },
  onboarding: { title: "Contractor checklist", kind: "note",
    note: "Confirm the start date and request access to the example operations vault." },
} as const;

type SampleKey = keyof typeof samples;
export function isSample(value: string): value is SampleKey {
  return Object.hasOwn(samples, value);
}
export const catalog = Object.entries(samples).map(([key, sample]) => ({ key, title: sample.title, kind: sample.kind }));

export function listCompanies(db: Queryable, user: string) {
  return db.query<Company>(
    `SELECT c.id, c.name, COALESCE(c.owner_id = $1, false) AS owner FROM vault_business_companies c
     WHERE c.owner_id = $1 OR EXISTS (
       SELECT 1 FROM vault_business_people p WHERE p.company_id = c.id AND p.user_id = $1
     ) ORDER BY lower(c.name), c.id`,
    [user],
  );
}

export function createCompany(db: Queryable, user: string, name: string) {
  return db.one<Company>(
    "INSERT INTO vault_business_companies (owner_id, name) VALUES ($1,$2) RETURNING id, name, true AS owner",
    [user, name],
  );
}

// Coordinate authorization checks with grants and membership changes. Business
// mutations and protected reads lock only this company, never an Envi project.
export function withCompany<T>(db: Db, user: string, id: string, work: (tx: Queryable, company: Company) => Promise<T>) {
  return db.transaction(async tx => {
    const company = await tx.one<Company>(
      "SELECT id, name, COALESCE(owner_id = $1, false) AS owner FROM vault_business_companies WHERE id = $2 FOR UPDATE",
      [user, id],
    );
    if (!company) return undefined;
    if (!company.owner && !await tx.one(
      "SELECT 1 FROM vault_business_people WHERE company_id = $1 AND user_id = $2", [id, user],
    )) return undefined;
    return work(tx, company);
  });
}

type VaultRow = Access & { id: string; name: string };

export function vaults(db: Queryable, company: Company, user: string, vaultId?: string) {
  return db.query<VaultRow>(
    `SELECT v.id, v.name, ($3 OR COALESCE(a.can_view, false)) AS view,
       ($3 OR COALESCE(a.can_edit, false)) AS edit, ($3 OR COALESCE(a.can_manage, false)) AS manage
     FROM vault_business_vaults v
     LEFT JOIN LATERAL (
       SELECT bool_or(g.permission IN ('view', 'edit')) AS can_view,
         bool_or(g.permission = 'edit') AS can_edit, bool_or(g.permission = 'manage') AS can_manage
       FROM vault_business_grants g WHERE g.vault_id = v.id AND (
         g.user_id = $2 OR EXISTS (SELECT 1 FROM vault_business_group_people p
           WHERE p.company_id = v.company_id AND p.group_id = g.group_id AND p.user_id = $2)
       )
     ) a ON true
     WHERE v.company_id = $1 AND ($4::uuid IS NULL OR v.id = $4)
       AND ($3 OR a.can_view OR a.can_manage)
     ORDER BY lower(v.name), v.id`,
    [company.id, user, company.owner, vaultId ?? null],
  );
}

export async function companyDetail(db: Queryable, company: Company, user: string) {
  const visible = await vaults(db, company, user);
  if (!company.owner) return { ...company, vaults: visible, people: [], groups: [], invitations: [] };
  const people = await db.query(
    `SELECT u.id, u.email FROM vault_business_people p JOIN users u ON u.id = p.user_id
     WHERE p.company_id = $1 ORDER BY u.email`,
    [company.id],
  );
  const groups = await db.query(
    `SELECT g.id, g.name, COALESCE((
       SELECT jsonb_agg(p.user_id ORDER BY p.user_id) FROM vault_business_group_people p WHERE p.group_id = g.id
     ), '[]'::jsonb) AS members
     FROM vault_business_groups g WHERE g.company_id = $1 ORDER BY lower(g.name)`,
    [company.id],
  );
  const invitations = await db.query(
    `SELECT id, email, expires_at, sent_at FROM vault_business_invitations WHERE company_id = $1 ORDER BY email`,
    [company.id],
  );
  return { ...company, vaults: visible, people, groups, invitations };
}

export async function vaultDetail(db: Queryable, vault: VaultRow) {
  const items = vault.view ? await db.query<{ id: string; sample_key: string }>(
    "SELECT id, sample_key FROM vault_business_items WHERE vault_id = $1 ORDER BY id", [vault.id],
  ) : [];
  const grants = vault.manage ? await db.query(
    `SELECT g.id, g.group_id, g.user_id, g.permission, COALESCE(t.name, u.email) AS principal
     FROM vault_business_grants g LEFT JOIN vault_business_groups t ON t.id = g.group_id
     LEFT JOIN users u ON u.id = g.user_id WHERE g.vault_id = $1 ORDER BY principal, g.permission`,
    [vault.id],
  ) : [];
  return {
    ...vault, grants,
    items: items.flatMap(item => isSample(item.sample_key)
      ? [{ id: item.id, key: item.sample_key, title: samples[item.sample_key].title, kind: samples[item.sample_key].kind }]
      : []),
    catalog: vault.edit ? catalog : [],
  };
}

async function getSample(db: Queryable, vault: string, id: string) {
  const result = await db.one<{ sample_key: string }>(
    "SELECT sample_key FROM vault_business_items WHERE vault_id = $1 AND id = $2", [vault, id],
  );
  return result && isSample(result.sample_key) ? samples[result.sample_key] : undefined;
}

export async function sampleDetail(db: Queryable, vault: string, id: string) {
  const sample = await getSample(db, vault, id);
  if (sample?.kind === "login") {
    return { kind: sample.kind, title: sample.title, note: sample.note, username: sample.username, website: sample.website };
  }
  return sample;
}

export async function revealSample(db: Queryable, vault: string, id: string) {
  const sample = await getSample(db, vault, id);
  return sample?.kind === "login" ? { password: sample.password } : undefined;
}
