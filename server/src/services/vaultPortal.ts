// Verify invited client inboxes and serve only their website's published snapshot.
import { equalHex, hashToken, randomBelow, randomToken, sha256Hex } from "../crypto";
import type { Deps } from "../deps";
import type { Db, Queryable } from "../db";
import { layout } from "../emails/layout";
import { noMailer } from "../mail";
import { claimOnce } from "./login";
import { recordActivity } from "./vaultActivity";
import { sampleUsername } from "./vaultLogins";
import { vaultLink } from "./vaultLinks";

const CODE_SECONDS = 600;
const SESSION_SECONDS = 7 * 86400;

export const websiteIdPattern = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
export const portalTokenPattern = /^[\da-f]{64}$/;

export async function listInvites(db: Queryable, owner: string, website: string) {
  const row = await db.one(
    `SELECT COALESCE((
       SELECT jsonb_agg(jsonb_build_object('id', i.id, 'email', i.email, 'sent_at', i.sent_at) ORDER BY i.email)
       FROM vault_portal_invites i WHERE i.website_id = w.id
     ), '[]'::jsonb) AS invites
     FROM vault_websites w JOIN vault_clients c ON c.id = w.client_id
     WHERE w.id = $1 AND c.owner_id = $2`,
    [website, owner],
  );
  return row?.invites;
}

export async function getInvite(deps: Deps, owner: string, website: string, email: string) {
  return deps.db.one<{ id: string; email: string; sent_at: string | null }>(
    `INSERT INTO vault_portal_invites (website_id, email)
     SELECT w.id, $3 FROM vault_websites w
     JOIN vault_clients c ON c.id = w.client_id
     JOIN vault_website_publications p ON p.website_id = w.id
     WHERE w.id = $1 AND c.owner_id = $2
     ON CONFLICT (website_id, email) DO UPDATE SET email = EXCLUDED.email
     RETURNING id, email, sent_at`,
    [website, owner, email],
  );
}

export async function sendInvite(deps: Deps, invite: { id: string; email: string }, website: string) {
  if (deps.mailer === noMailer) throw new Error("Email delivery is unavailable.");
  const url = vaultLink(deps.config, `/portal/${website}`);
  await deps.mailer.send({
    to: invite.email,
    subject: "Your website handoff in Envi Vault",
    text: `Open your website handoff at ${url}\n\nEnter the invited email address to receive a one-time code. You can return to this same link later.`,
    html: layout({
      preheader: "Open your website details with your invited email.",
      title: "Your website handoff",
      body: ["Open the handoff, then verify your email address. Save the link so you can return when you need your website details."],
      button: { href: url, label: "View website details" },
      footer: "You were invited to a website handoff in Envi Vault.",
    }),
  });
  return deps.db.transaction(async tx => {
    const sent = await tx.one<{ id: string; email: string; sent_at: string }>(
      "UPDATE vault_portal_invites SET sent_at = $2 WHERE id = $1 AND website_id = $3 RETURNING id, email, sent_at",
      [invite.id, deps.now(), website],
    );
    if (sent) await recordActivity(tx, { action: "invite_sent", website, contact: sent.email });
    return sent;
  });
}

export function revokeInvite(db: Db, owner: string, website: string, invite: string) {
  return db.transaction(async tx => {
    const removed = await tx.one<{ email: string }>(
      `DELETE FROM vault_portal_invites i USING vault_websites w, vault_clients c
       WHERE i.id = $1 AND i.website_id = $2 AND w.id = i.website_id
         AND c.id = w.client_id AND c.owner_id = $3
       RETURNING i.email`,
      [invite, website, owner],
    );
    if (!removed) return false;
    await recordActivity(tx, { action: "invite_revoked", website, contact: removed.email });
    return true;
  });
}

type Challenge = { invite: string; website: string; digest: string };

export async function requestCode(deps: Deps, website: string, email: string) {
  const challenge = randomToken();
  const invite = await deps.db.one<{ id: string }>(
    `SELECT i.id FROM vault_portal_invites i JOIN vault_website_publications p ON p.website_id = i.website_id
     WHERE i.website_id = $1 AND i.email = $2 AND i.sent_at IS NOT NULL`,
    [website, email],
  );
  // A missing or throttled recipient gets the same response shape.
  if (!invite || await deps.redis.incr(`vault:code:invite:${invite.id}`, 3600) > 5 || deps.mailer === noMailer) return challenge;
  const code = String(randomBelow(1_000_000)).padStart(6, "0");
  const key = `vault:code:${await sha256Hex(challenge)}`;
  const state: Challenge = { invite: invite.id, website, digest: await sha256Hex(challenge + code) };
  await deps.redis.set(key, JSON.stringify(state), CODE_SECONDS);
  deps.background(deps.mailer.send({
    to: email, subject: "Your Envi Vault verification code",
    text: `Your Envi Vault code is ${code}. It works once and expires in 10 minutes.`,
    html: layout({ preheader: "Your website handoff verification code", title: "Verify your email", code,
      body: ["Enter this code on the website handoff page. It works once and expires in 10 minutes."],
      footer: "If you didn't request this code, you can ignore this email." }),
  }).catch(async () => { await deps.redis.del(key).catch(() => {}); }));
  return challenge;
}

export async function verifyCode(deps: Deps, website: string, challenge: string, code: string) {
  const key = `vault:code:${await sha256Hex(challenge)}`;
  const raw = await deps.redis.get(key);
  if (!raw || await deps.redis.incr(key + ":guesses", CODE_SECONDS) > 5) return null;
  const state = JSON.parse(raw) as Challenge;
  if (state.website !== website || !equalHex(state.digest, await sha256Hex(challenge + code))) return null;
  if (!await claimOnce(deps.redis, key + ":spent", CODE_SECONDS)) return null;
  await deps.redis.del(key);
  const token = randomToken();
  const expires = new Date(deps.now().getTime() + SESSION_SECONDS * 1000);
  const inserted = await deps.db.exec(
    `INSERT INTO vault_portal_sessions (token_hash, invite_id, expires_at)
     SELECT $1, i.id, $4 FROM vault_portal_invites i
     JOIN vault_website_publications p ON p.website_id = i.website_id
     WHERE i.id = $2 AND i.website_id = $3 AND i.sent_at IS NOT NULL FOR KEY SHARE OF i`,
    [await hashToken(token), state.invite, website, expires],
  );
  if (!inserted) return null;
  await deps.db.exec(
    "DELETE FROM vault_portal_sessions WHERE invite_id = $1 AND expires_at <= $2",
    [state.invite, deps.now()],
  );
  return { token, max_age: SESSION_SECONDS };
}

export async function readPortal(deps: Deps, website: string, token: string) {
  return deps.db.one(
    `SELECT p.snapshot, p.published_at, COALESCE((
       SELECT jsonb_agg(jsonb_build_object('id', l.id, 'label', l.label, 'username', $4::text) ORDER BY l.label, l.id)
       FROM vault_sample_login_grants g JOIN vault_sample_logins l ON l.id = g.login_id
       WHERE g.invite_id = i.id AND g.website_id = i.website_id
     ), '[]'::jsonb) AS logins FROM vault_portal_sessions s
     JOIN vault_portal_invites i ON i.id = s.invite_id
     JOIN vault_website_publications p ON p.website_id = i.website_id
     WHERE s.token_hash = $1 AND i.website_id = $2 AND s.expires_at > $3`,
    [await hashToken(token), website, deps.now(), sampleUsername],
  );
}

export async function endPortal(db: Queryable, website: string, token: string) {
  await db.exec(
    `DELETE FROM vault_portal_sessions s USING vault_portal_invites i
     WHERE s.invite_id = i.id AND i.website_id = $1 AND s.token_hash = $2`,
    [website, await hashToken(token)],
  );
}
