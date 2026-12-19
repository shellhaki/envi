// GitHub OAuth sign-in: start URL and callback exchange. State lives in
// Redis for ten minutes and is single-use, so a captured link replays nothing.

import type { Deps } from "../deps";
import { Invalid } from "../errors";
import { claimOnce } from "./login";
import { hasPassword } from "./passwords";
import { startSession, tokensReply } from "./sessions";
import { findOrCreateAccount } from "./workspace";

export class PasswordNeeded extends Error {}

const STATE_SECONDS = 10 * 60;
const SCOPES = "read:user user:email";
const USER_AGENT = "Envi (+https://envisecrets.com)";

// githubEnabled says whether "Continue with GitHub" is on: both the client id
// and the secret are set. Users-file instances never offer it; their admin
// owns the user list.
export function githubEnabled(deps: Deps): boolean {
  return !deps.users && deps.config.github.clientId !== "" && deps.config.github.secret !== "";
}

function callbackUrl(deps: Deps): string {
  return deps.config.webUrl.replace(/\/+$/, "") + "/auth/callback";
}

// safeNext keeps only a same-origin landing path. Anything else (an absolute URL to another
// origin, a protocol-relative or backslash trick like /\\evil.com that WHATWG parsing sends
// off-site, or control characters) becomes the default "", never a post-login open redirect.
function safeNext(deps: Deps, next: string): string {
  if (!next || /[\u0000-\u0020\u007f\\]/.test(next)) return "";
  try {
    const base = new URL(deps.config.webUrl);
    const url = new URL(next, base);
    if (url.origin !== base.origin) return "";
    return url.pathname + url.search + url.hash;
  } catch {
    return "";
  }
}

// startGitHub stores where to land after sign-in and returns the GitHub page.
export async function startGitHub(deps: Deps, next: string): Promise<string> {
  const state = crypto.randomUUID().replace(/-/g, "");
  await deps.redis.set(`oauth:${state}`, JSON.stringify({ next: safeNext(deps, next ?? "") }), STATE_SECONDS);
  const params = new URLSearchParams({
    client_id: deps.config.github.clientId,
    redirect_uri: callbackUrl(deps),
    scope: SCOPES,
    state,
  });
  return `https://github.com/login/oauth/authorize?${params}`;
}

type GitHubError = { error?: string; error_description?: string; access_token?: string };

async function githubCode(deps: Deps, code: string): Promise<string> {
  const res = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json", "User-Agent": USER_AGENT },
    body: JSON.stringify({
      client_id: deps.config.github.clientId,
      client_secret: deps.config.github.secret,
      code,
      redirect_uri: callbackUrl(deps),
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const out = (await res.json().catch(() => ({}))) as GitHubError;
  if (!res.ok || !out.access_token) throw new Invalid("GitHub refused the sign-in; start again");
  return out.access_token;
}

type GitHubEmail = { email?: string; primary?: boolean; verified?: boolean };

// primaryVerifiedEmail picks the address GitHub proved belongs to this person.
async function primaryVerifiedEmail(token: string): Promise<string> {
  const res = await fetch("https://api.github.com/user/emails", {
    headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${token}`, "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Invalid("could not read your GitHub email; start again");
  const list = (await res.json().catch(() => [])) as GitHubEmail[];
  const pick = list.find((e) => e.primary && e.verified) ?? list.find((e) => e.verified);
  const email = pick?.email?.trim().toLowerCase();
  if (!email) throw new Invalid("this GitHub account has no verified email; add one, then try again");
  return email;
}

// finishGitHub trades a one-time state and code for a session, creating the
// account when the verified email is new. Accounts with a password keep it:
// GitHub never bypasses it.
export async function finishGitHub(deps: Deps, code: string, state: string) {
  const raw = await deps.redis.get(`oauth:${state}`);
  if (!raw) throw new Invalid("unknown or expired GitHub sign-in; start again");
  // Single-use even when two callbacks race the same state (see claimOnce in login.ts).
  if (!(await claimOnce(deps.redis, `oauth:take:${state}`, STATE_SECONDS))) {
    throw new Invalid("unknown or expired GitHub sign-in; start again");
  }
  await deps.redis.del(`oauth:${state}`);
  const token = await githubCode(deps, code);
  const email = await primaryVerifiedEmail(token);
  if (await hasPassword(deps, email)) throw new PasswordNeeded();
  const userId = await findOrCreateAccount(deps, email);
  return { reply: tokensReply(await startSession(deps.db, userId)), next: safeNext(deps, (JSON.parse(raw) as { next?: string }).next ?? "") };
}
