// Manage sample logins, explicit per-contact grants and single-use email confirmation for access.
import { equalHex, hashToken, randomBelow, randomToken, sha256Hex } from "../crypto";
import type { Db, Queryable } from "../db";
import type { Deps } from "../deps";
import { layout } from "../emails/layout";
import { noMailer } from "../mail";
import { claimOnce } from "./login";
import { recordActivity } from "./vaultActivity";

export const sampleUsername = "admin@sample.example";
const samplePassword = "Envi-Sample-Only!";
const CONFIRM_SECONDS = 300;
export type Purpose = "reveal" | "copy";

export async function listLogins(db: Queryable, owner: string, website: string) {
  const site = await db.one(
    `SELECT COALESCE(jsonb_agg(jsonb_build_object(
       'id', l.id, 'label', l.label, 'username', $3::text, 'shared_with',
       COALESCE((SELECT jsonb_agg(g.invite_id ORDER BY g.invite_id)
                 FROM vault_sample_login_grants g WHERE g.login_id = l.id), '[]'::jsonb)
     ) ORDER BY l.label, l.id) FILTER (WHERE l.id IS NOT NULL), '[]'::jsonb) AS logins
     FROM vault_websites w JOIN vault_clients c ON c.id = w.client_id
     LEFT JOIN vault_sample_logins l ON l.website_id = w.id
     WHERE w.id = $1 AND c.owner_id = $2
     GROUP BY w.id`,
    [website, owner, sampleUsername],
  );
  return site?.logins;
}

export function createLogin(db: Queryable, owner: string, website: string, label: string) {
  return db.one(
    `INSERT INTO vault_sample_logins (website_id, label)
     SELECT w.id, $3 FROM vault_websites w JOIN vault_clients c ON c.id = w.client_id
     WHERE w.id = $1 AND c.owner_id = $2 RETURNING id, label`,
    [website, owner, label],
  );
}

export function grantLogin(db: Db, owner: string, website: string, login: string, invite: string) {
  return db.transaction(async tx => {
    const contact = await tx.one<{ email: string }>(
      `SELECT i.email FROM vault_websites w JOIN vault_clients c ON c.id = w.client_id
       JOIN vault_website_publications p ON p.website_id = w.id
       JOIN vault_sample_logins l ON l.website_id = w.id AND l.id = $3
       JOIN vault_portal_invites i ON i.website_id = w.id AND i.id = $4 AND i.sent_at IS NOT NULL
       WHERE w.id = $1 AND c.owner_id = $2
       FOR KEY SHARE OF i, l`,
      [website, owner, login, invite],
    );
    if (!contact) return false;
    const inserted = await tx.exec(
      `INSERT INTO vault_sample_login_grants (website_id, login_id, invite_id)
       VALUES ($1, $2, $3) ON CONFLICT (login_id, invite_id) DO NOTHING`,
      [website, login, invite],
    );
    if (inserted) await recordActivity(tx, { action: "login_shared", website, login, contact: contact.email });
    return true;
  });
}

export function revokeLogin(db: Db, owner: string, website: string, login: string, invite: string) {
  return db.transaction(async tx => {
    const contact = await tx.one<{ email: string }>(
      `DELETE FROM vault_sample_login_grants g USING vault_websites w, vault_clients c, vault_portal_invites i
       WHERE g.website_id = $1 AND g.login_id = $3 AND g.invite_id = $4
         AND w.id = g.website_id AND c.id = w.client_id AND c.owner_id = $2 AND i.id = g.invite_id
       RETURNING i.email`,
      [website, owner, login, invite],
    );
    if (!contact) return false;
    await recordActivity(tx, { action: "login_unshared", website, login, contact: contact.email });
    return true;
  });
}

// Both issuing and spending a code look up current access, including the live
// session and the specific grant. An invitation or a grant recreated after
// revocation has a new ID, so a code for the old grant stays unusable.
async function activeGrant(db: Queryable, website: string, login: string, session: Buffer, now: Date, lock = false) {
  return db.one<{ id: string; email: string }>(
    `SELECT g.id, i.email
     FROM vault_portal_sessions s JOIN vault_portal_invites i ON i.id = s.invite_id
     JOIN vault_website_publications p ON p.website_id = i.website_id
     JOIN vault_sample_login_grants g ON g.invite_id = i.id AND g.website_id = i.website_id
     WHERE s.token_hash = $1 AND i.website_id = $2 AND g.login_id = $3 AND s.expires_at > $4
     ${lock ? "FOR KEY SHARE OF s, g" : ""}`,
    [session, website, login, now],
  );
}

type Confirmation = { grant: string; session: string; website: string; login: string; purpose: Purpose; digest: string };

export async function requestLoginCode(deps: Deps, website: string, login: string, token: string, purpose: Purpose) {
  const session = await hashToken(token);
  const grant = await activeGrant(deps.db, website, login, session, deps.now());
  if (!grant) return "denied";
  if (deps.mailer === noMailer) return "unavailable";
  if (await deps.redis.incr(`vault:login-confirm:grant:${grant.id}`, 3600) > 20) return "limited";
  const challenge = randomToken();
  const code = String(randomBelow(1_000_000)).padStart(6, "0");
  const key = `vault:login-confirm:${await sha256Hex(challenge)}`;
  const state: Confirmation = {
    grant: grant.id, session: session.toString("hex"), website, login, purpose, digest: await sha256Hex(challenge + code),
  };
  await deps.redis.set(key, JSON.stringify(state), CONFIRM_SECONDS);
  try {
    await deps.mailer.send({
      to: grant.email, subject: "Confirm shared login access in Envi Vault",
      text: `Your Envi Vault code to ${purpose} a sample login is ${code}. It expires in 5 minutes and works once.`,
      html: layout({ preheader: "Your shared login verification code", title: "Confirm shared login access", code,
        body: [`Enter this code to ${purpose} the sample login. It works once and expires in 5 minutes.`],
        footer: "If you didn't request access, ignore this email." }),
    });
  } catch {
    await deps.redis.del(key).catch(() => {});
    return "unavailable";
  }
  return { challenge };
}

export async function confirmLoginCode(deps: Deps, website: string, login: string, token: string, purpose: Purpose, challenge: string, code: string) {
  const key = `vault:login-confirm:${await sha256Hex(challenge)}`;
  const raw = await deps.redis.get(key);
  if (!raw || await deps.redis.incr(key + ":guesses", CONFIRM_SECONDS) > 5) return null;
  const state = JSON.parse(raw) as Confirmation;
  const session = await hashToken(token);
  if (state.session !== session.toString("hex") || state.website !== website || state.login !== login || state.purpose !== purpose ||
      !equalHex(state.digest, await sha256Hex(challenge + code))) return null;

  if (!await claimOnce(deps.redis, key + ":spent", CONFIRM_SECONDS)) return null;
  await deps.redis.del(key);
  return deps.db.transaction(async tx => {
    const grant = await activeGrant(tx, website, login, session, deps.now(), true);
    if (grant?.id !== state.grant) return null;
    await recordActivity(tx, {
      action: purpose === "copy" ? "login_copy" : "login_reveal",
      website, login, contact: grant.email,
    });
    return { password: samplePassword };
  });
}
