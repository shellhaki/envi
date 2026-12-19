// Issue and spend company-scoped invitations without changing Envi account sessions.
import { hmacSha256Hex, randomBelow } from "../crypto";
import type { Deps } from "../deps";
import { escapeHtml } from "../emails/html";
import { layout } from "../emails/layout";
import { withCompany } from "./vaultBusiness";
import { recordBusinessActivity } from "./vaultBusinessActivity";
import { vaultLink } from "./vaultLinks";

function inviteDigest(deps: Deps, company: string, email: string, code: string) {
  return hmacSha256Hex(
    deps.config.preloginSecret || deps.config.encryptionKey,
    `business-employee-invite:${company}:${email}:${code}`,
  );
}

export async function issue(deps: Deps, owner: string, companyId: string, email: string) {
  const code = String(randomBelow(100_000_000)).padStart(8, "0");
  const digest = await inviteDigest(deps, companyId, email, code);
  const expiry = new Date(deps.now().getTime() + 7 * 86400_000);
  const issued = await withCompany(deps.db, owner, companyId, async (tx, company) => {
    if (!company.owner) return "forbidden" as const;
    const existing = await tx.one(
      `SELECT 1 FROM users u WHERE lower(u.email) = $2 AND (
        u.id = $3 OR EXISTS (SELECT 1 FROM vault_business_people p WHERE p.company_id = $1 AND p.user_id = u.id)
      )`, [companyId, email, owner],
    );
    if (existing) return "member" as const;
    const pending = await tx.one<{ id: string }>(
      `INSERT INTO vault_business_invitations (company_id, email, code_digest, expires_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (company_id, email) DO UPDATE
       SET code_digest = EXCLUDED.code_digest, expires_at = EXCLUDED.expires_at, sent_at = NULL
       RETURNING id`,
      [companyId, email, digest, expiry],
    );
    return pending && { id: pending.id, name: company.name };
  });
  if (!issued || typeof issued === "string") return issued;

  const url = vaultLink(deps.config, `/app?workspace=business&company=${companyId}&section=invite`);
  await deps.mailer.send({
    to: email,
    subject: "Company invitation in Envi Vault",
    text: `Open ${url}, sign in as ${email}, and enter code ${code}. This invitation expires in seven days.`,
    html: layout({
      preheader: "You've been invited to a Business company in Envi Vault.",
      title: "Join your company",
      body: [`You were invited to ${escapeHtml(issued.name)}. Sign in with this email address and enter the invitation code. Vault access is assigned separately.`],
      code, button: { href: url, label: "Open company invitation" },
      footer: "The invitation expires in seven days.",
    }),
  });
  return withCompany(deps.db, owner, companyId, async (tx, company) => {
    if (!company.owner) return undefined;
    const sent = await tx.exec(
      "UPDATE vault_business_invitations SET sent_at = $2 WHERE id = $1 AND code_digest = $3",
      [issued.id, deps.now(), digest],
    );
    if (!sent) return undefined;
    await recordBusinessActivity(tx, companyId, owner, { action: "invite_sent", contact: email });
    return "sent" as const;
  });
}

export async function pending(deps: Deps, user: string, companyId: string) {
  return deps.db.one(
    `SELECT c.id, c.name, i.email
     FROM vault_business_invitations i JOIN vault_business_companies c ON c.id = i.company_id
     JOIN users u ON u.id = $1 AND lower(u.email) = i.email
     WHERE c.id = $2 AND c.owner_id IS NOT NULL AND i.sent_at IS NOT NULL AND i.expires_at > $3`,
    [user, companyId, deps.now()],
  );
}

export async function accept(deps: Deps, user: string, companyId: string, code: string) {
  const account = await deps.db.one<{ email: string }>("SELECT lower(email) AS email FROM users WHERE id = $1", [user]);
  if (!account) return false;
  const digest = await inviteDigest(deps, companyId, account.email, code);
  return deps.db.transaction(async tx => {
    // The same company lock guards membership changes and reads of protected items.
    const company = await tx.one("SELECT 1 FROM vault_business_companies WHERE id = $1 AND owner_id IS NOT NULL FOR UPDATE", [companyId]);
    if (!company) return false;
    const invitation = await tx.one(
      `DELETE FROM vault_business_invitations i USING users u
       WHERE u.id = $1 AND i.company_id = $2 AND i.email = lower(u.email)
         AND i.code_digest = $3 AND i.sent_at IS NOT NULL AND i.expires_at > $4
       RETURNING i.id`,
      [user, companyId, digest, deps.now()],
    );
    if (!invitation) return false;
    const joined = await tx.exec(
      "INSERT INTO vault_business_people (company_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
      [companyId, user],
    );
    if (joined) await recordBusinessActivity(tx, companyId, user, { action: "invite_accepted", person: user });
    return true;
  });
}
