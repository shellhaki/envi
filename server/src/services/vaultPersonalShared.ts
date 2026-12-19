// Keep shared Personal vaults separate from each person's private sample selections.
import { hmacSha256Hex, randomBelow } from "../crypto";
import type { Db, Queryable } from "../db";
import type { Deps } from "../deps";
import { escapeHtml } from "../emails/html";
import { layout } from "../emails/layout";
import { isExample, sampleSummary, type Stored } from "./vaultPersonal";
import { vaultLink } from "./vaultLinks";

export type MemberRole = "viewer" | "editor";
type Role = "owner" | MemberRole;

// Owner IDs and member IDs come from the authenticated Envi session.
const access = `FROM vault_personal_shared v
  LEFT JOIN vault_personal_shared_access a ON a.vault_id = v.id AND a.member_id = $1
  WHERE (v.owner_id = $1 OR a.member_id = $1)`;
const role = "CASE WHEN v.owner_id = $1 THEN 'owner' ELSE a.role END";

export function listVaults(db: Queryable, user: string) {
  return db.query(`SELECT v.id, v.name, ${role} AS role ${access} ORDER BY lower(v.name), v.id`, [user]);
}

export function createVault(db: Queryable, user: string, name: string) {
  return db.one(
    "INSERT INTO vault_personal_shared (owner_id, name) VALUES ($1, $2) RETURNING id, name, 'owner' AS role",
    [user, name],
  );
}

export async function vaultDetail(db: Queryable, user: string, id: string, now: Date) {
  const vault = await db.one<{ id: string; name: string; role: Role }>(
    `SELECT v.id, v.name, ${role} AS role ${access} AND v.id = $2`,
    [user, id],
  );
  if (!vault) {
    const pending = await db.one(
      `SELECT v.id, v.name, a.role, a.email FROM vault_personal_shared v
       JOIN vault_personal_shared_access a ON a.vault_id = v.id
       JOIN users u ON u.id = $1 AND lower(u.email) = a.email
       WHERE v.id = $2 AND a.member_id IS NULL AND a.sent_at IS NOT NULL AND a.expires_at > $3`,
      [user, id, now],
    );
    return pending ? { invitation: pending } : undefined;
  }
  // Every read checks the current membership, including reads after revocation.
  const items = await db.query<Stored>(
    `SELECT i.id, i.sample_key FROM vault_personal_shared_items i
     JOIN (SELECT v.id ${access} AND v.id = $2) allowed ON allowed.id = i.vault_id
     ORDER BY i.added_at DESC, i.id`,
    [user, id],
  );
  const people = await db.query(
    `SELECT a.id, a.email, a.role, a.member_id IS NOT NULL AS accepted,
       a.sent_at, a.expires_at
     FROM vault_personal_shared_access a
     JOIN (SELECT v.id, ${role} AS role ${access} AND v.id = $2) allowed ON allowed.id = a.vault_id
     WHERE allowed.role = 'owner' OR a.member_id IS NOT NULL ORDER BY a.email`,
    [user, id],
  );
  return { vault, items: items.filter(item => isExample(item.sample_key)).map(sampleSummary), people };
}

export async function inviteContact(deps: Deps, user: string, id: string, email: string, memberRole: MemberRole) {
  const code = String(randomBelow(100_000_000)).padStart(8, "0");
  const digest = await inviteDigest(deps, id, email, code);
  const expires = new Date(deps.now().getTime() + 7 * 86400_000);
  const invitation = await deps.db.one<{ id: string; email: string; name: string }>(
    `WITH pending AS (
       INSERT INTO vault_personal_shared_access (vault_id, email, role, expires_at, code_digest)
       SELECT v.id, $3, $4, $5, $6 FROM vault_personal_shared v JOIN users u ON u.id = v.owner_id
       WHERE v.id = $2 AND v.owner_id = $1 AND lower(u.email) <> $3
       ON CONFLICT (vault_id, email) DO UPDATE SET role = EXCLUDED.role, expires_at = EXCLUDED.expires_at,
         code_digest = EXCLUDED.code_digest, sent_at = NULL
       WHERE vault_personal_shared_access.member_id IS NULL
       RETURNING id, email, vault_id
     )
     SELECT pending.id, pending.email, v.name FROM pending JOIN vault_personal_shared v ON v.id = pending.vault_id`,
    [user, id, email, memberRole, expires, digest],
  );
  if (!invitation) return false;
  const url = vaultLink(deps.config, `/app?workspace=personal&view=shared&vault=${id}`);
  await deps.mailer.send({
    to: invitation.email, subject: "Invitation to a shared vault in Envi Vault",
    text: `Open ${url}, sign in as ${invitation.email}, and enter code ${code}. This invitation expires in seven days.`,
    html: layout({
      preheader: "You've been invited to a Personal shared vault.",
      title: "Open your shared vault",
      body: [`You were invited to ${escapeHtml(invitation.name)} as a ${memberRole}. Sign in with this email address and enter the invitation code.`],
      code, button: { href: url, label: "Open shared vault" },
      footer: "The invitation expires in seven days.",
    }),
  });
  const sent = await deps.db.exec(
    "UPDATE vault_personal_shared_access SET sent_at = $2 WHERE id = $1 AND code_digest = $3",
    [invitation.id, deps.now(), digest],
  );
  return Boolean(sent);
}

function inviteDigest(deps: Deps, id: string, email: string, code: string) {
  return hmacSha256Hex(deps.config.preloginSecret || deps.config.encryptionKey, `personal-shared-invite:${id}:${email}:${code}`);
}

export async function acceptInvite(deps: Deps, user: string, id: string, code: string) {
  const account = await deps.db.one<{ email: string }>("SELECT lower(email) AS email FROM users WHERE id = $1", [user]);
  if (!account) return 0;
  const digest = await inviteDigest(deps, id, account.email, code);
  return deps.db.exec(
    `UPDATE vault_personal_shared_access a SET member_id = $1, code_digest = NULL
     FROM users u WHERE u.id = $1 AND a.vault_id = $2 AND lower(u.email) = a.email
       AND a.code_digest = $3 AND a.member_id IS NULL AND a.sent_at IS NOT NULL AND a.expires_at > $4`,
    [user, id, digest, deps.now()],
  );
}

export function revokeAccess(db: Queryable, user: string, id: string, invitation: string) {
  return db.exec(
    `DELETE FROM vault_personal_shared_access a USING vault_personal_shared v
     WHERE a.id = $3 AND a.vault_id = v.id AND v.id = $2 AND v.owner_id = $1`,
    [user, id, invitation],
  );
}

async function mayEdit(db: Queryable, user: string, id: string) {
  if (await db.one("SELECT id FROM vault_personal_shared WHERE id = $2 AND owner_id = $1 FOR KEY SHARE", [user, id])) return true;
  return Boolean(await db.one(
    "SELECT id FROM vault_personal_shared_access WHERE vault_id = $2 AND member_id = $1 AND role = 'editor' FOR KEY SHARE",
    [user, id],
  ));
}

export function shareSample(db: Db, user: string, id: string, privateItem: string) {
  return db.transaction(async tx => {
    if (!await mayEdit(tx, user, id)) return "forbidden" as const;
    return tx.one<Stored>(
      `INSERT INTO vault_personal_shared_items (vault_id, sample_key)
       SELECT $2, sample_key FROM vault_personal_samples WHERE owner_id = $1 AND id = $3
       ON CONFLICT (vault_id, sample_key) DO UPDATE SET sample_key = EXCLUDED.sample_key
       RETURNING id, sample_key`,
      [user, id, privateItem],
    );
  });
}

export function sharedItem(db: Queryable, user: string, id: string, item: string) {
  return db.one<Stored>(
    `SELECT i.id, i.sample_key FROM vault_personal_shared_items i
     JOIN (SELECT v.id ${access} AND v.id = $2) allowed ON allowed.id = i.vault_id WHERE i.id = $3`,
    [user, id, item],
  );
}

export function removeSample(db: Db, user: string, id: string, item: string) {
  return db.transaction(async tx => {
    if (!await mayEdit(tx, user, id)) return "forbidden" as const;
    return tx.exec("DELETE FROM vault_personal_shared_items WHERE vault_id = $1 AND id = $2", [id, item]);
  });
}
