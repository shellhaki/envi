// Sign in with Envi Auth, on Envi Cloud: people prove who they are at auth.envisecrets.com and come back with a code.
//
// Auth never sees a password or an encryption key. The browser seals the KEK (the key that opens someone's
// private key) to this server, Auth passes the sealed box along, and only this server can open it.
// Off unless ENVI_AUTH_URL, ENVI_AUTH_CLIENT_SECRET and ENVI_AUTH_HANDOFF_KEY are set, so self-hosted
// instances keep their own sign-in.

import { randomToken, sha256Hex } from "../crypto";
import type { Deps } from "../deps";
import { deriveKey, open, unwrap, wrap } from "../envelope";
import { Expired, decode } from "./passwords";
import { Forbidden, Invalid } from "../errors";
import { createUserKeys, hasUserKeys, openUserKey, openWithRecoveryKey, phase, rewrapUserKey } from "./keys";
import { claimOnce } from "./login";
import { forgetProfile } from "./profile";
import { endAllSessions } from "./sessions";
import { backfillLoginSecret, checkLoginTotp, deviceTrusted, totpEnabled } from "./twoFactor";
import { provision } from "./workspace";

const START_SECONDS = 60 * 60;
const STEP_SECONDS = 10 * 60;
const STEP_PURPOSE = "envi/auth-step/v1";

export const enviAuthOn = (deps: Deps) => Boolean(!deps.users && deps.config.enviAuth.url && deps.config.enviAuth.clientSecret && deps.config.enviAuth.handoffKey);

// --- talking to Auth -----------------------------------------------------------------

export async function authApi(deps: Deps, path: string, form: [string, string][], timeout = 10_000): Promise<Response> {
  const { apiUrl, clientId, clientSecret } = deps.config.enviAuth;
  return fetch(apiUrl + path, {
    method: "POST",
    headers: { Authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form).toString(),
    signal: AbortSignal.timeout(timeout),
  });
}

// callbackFor is where Auth sends people back: the dashboard, or Vault's own address when they started there.
function callbackFor(deps: Deps, origin: string): string {
  const { webUrl, vaultUrl } = deps.config;
  const site = vaultUrl && origin === new URL(vaultUrl).origin ? origin : new URL(webUrl).origin;
  return `${site}/api/auth/envi/callback`;
}

type Started = { nonce: string; verifier: string; callback: string; next: string };

// startSignIn makes the Auth page's address. The browser keeps the state in a cookie, so a link made for
// someone else's sign-in is refused when it comes back.
export async function startSignIn(deps: Deps, input: { next: string; origin: string }): Promise<{ url: string; state: string }> {
  const state = randomToken();
  const started: Started = { nonce: randomToken(), verifier: randomToken(), callback: callbackFor(deps, input.origin), next: input.next.slice(0, 1000) };
  await deps.redis.set(`envi-auth:${await sha256Hex(state)}`, JSON.stringify(started), START_SECONDS);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(started.verifier));
  const url = new URL("/authorize", deps.config.enviAuth.url);
  url.search = new URLSearchParams({
    client_id: deps.config.enviAuth.clientId, redirect_uri: started.callback, response_type: "code", state, nonce: started.nonce,
    code_challenge: Buffer.from(digest).toString("base64url"), code_challenge_method: "S256",
    // Always ask for the password: without it the browser has no KEK to hand over.
    prompt: "login",
  }).toString();
  return { url: url.toString(), state };
}

type KeyChange = { id: string; sealed: string };
type AuthReply = { id_token: string; refresh_token: string; sealed_kek?: string; key_changes?: KeyChange[] };
type Claims = { iss: string; aud: string; exp: number; nonce: string; sub: string; email: string; email_verified: boolean };

// What a finished step gives the route. userKey: start a session holding it. Otherwise there is another step.
export type Step = { userId: string; userKey: Uint8Array; usedRecoveryCode: boolean } | { challenge: string; step: "totp" | "recovery" };

export async function finishSignIn(deps: Deps, input: { code: string; state: string; deviceToken: string }): Promise<{ result: Step; next: string; authToken: string }> {
  const key = `envi-auth:${await sha256Hex(input.state)}`;
  const stored = await deps.redis.get(key);
  if (!stored || !(await claimOnce(deps.redis, `${key}:take`, START_SECONDS))) throw new Expired("this sign-in has expired; start again");
  await deps.redis.del(key);
  const started = JSON.parse(stored) as Started;

  const response = await authApi(deps, "/token", [
    ["grant_type", "authorization_code"], ["code", input.code], ["redirect_uri", started.callback], ["code_verifier", started.verifier],
  ]);
  if (response.status >= 500) throw new Error(`Envi Auth answered ${response.status}`);
  if (!response.ok) throw new Expired("this sign-in has expired; start again");
  const reply = (await response.json()) as AuthReply;
  const claims = readClaims(deps, reply.id_token, started.nonce);
  if (!reply.sealed_kek) throw new Invalid("Envi Auth sent no key; sign in again with your password");

  const userId = await findUser(deps, claims);
  await forgetProfile(deps, claims.sub);
  const { clientId, handoffKey } = deps.config.enviAuth;
  const privateKey = decode(handoffKey, 32, "ENVI_AUTH_HANDOFF_KEY");
  const kek = await open(privateKey, Buffer.from(reply.sealed_kek, "base64url"), `handoff|${clientId}|${claims.email}`);
  if (reply.key_changes?.length) await applyKeyChanges(deps, userId, claims, privateKey, reply.key_changes);

  const back = { next: started.next, authToken: reply.refresh_token };
  if ((await totpEnabled(deps.db, userId)) && !(await deviceTrusted(deps.db, userId, input.deviceToken))) {
    await copyAuthenticator(deps, userId, kek);
    return { result: await askFor(deps, "totp", userId, kek), ...back };
  }
  return { result: await openAccount(deps, userId, kek), ...back };
}

// The ID token came straight from Auth over TLS, in answer to our secret, so its signature adds nothing
// (OpenID Connect Core 3.1.3.7). Who it is for still matters.
function readClaims(deps: Deps, idToken: string, nonce: string): Claims {
  const claims = JSON.parse(Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString()) as Claims;
  const { url, clientId } = deps.config.enviAuth;
  if (claims.iss !== url || claims.aud !== clientId || claims.nonce !== nonce || !(claims.exp > Date.now() / 1000) || !claims.sub || !claims.email || claims.email_verified !== true) {
    throw new Forbidden("Envi Auth's answer wasn't for this sign-in");
  }
  return claims;
}

// findUser finds the account linked to an Auth person. The first time, it links the account with the email
// Auth checked (made before Auth, or by an invitation), or makes a new one.
async function findUser(deps: Deps, claims: Claims): Promise<string> {
  const linked = await deps.db.one(`SELECT id FROM users WHERE auth_id = $1`, [claims.sub]);
  if (linked) return linked.id as string;
  const existing = await deps.db.one(`SELECT id FROM users WHERE lower(email) = $1 ORDER BY email = $1 DESC, created_at LIMIT 1`, [claims.email]);
  const userId = existing ? (existing.id as string) : (await provision(deps, claims.email)).userId;
  const changed = await deps.db.exec(`UPDATE users SET auth_id = $2 WHERE id = $1 AND (auth_id IS NULL OR auth_id = $2)`, [userId, claims.sub]);
  if (!changed) throw new Forbidden("this email belongs to an account linked to another Envi sign-in");
  return userId;
}

// --- the account's key ---------------------------------------------------------------

const opens = (deps: Deps, userId: string, kek: Uint8Array) => openUserKey(deps.db, userId, kek).catch((err) => {
  if (err instanceof Forbidden) return null;
  throw err;
});

// applyKeyChanges catches up with passwords changed at Auth: each box holds the old KEK and the new one.
async function applyKeyChanges(deps: Deps, userId: string, claims: Claims, privateKey: Uint8Array, changes: KeyChange[]) {
  for (const change of changes) {
    const pair = await open(privateKey, Buffer.from(change.sealed, "base64url"), `key-change|${deps.config.enviAuth.clientId}|${claims.email}`).catch(() => null);
    const userKey = pair && (await opens(deps, userId, pair.slice(0, 32)));
    if (userKey) await rewrapUserKey(deps.db, userId, userKey, pair.slice(32));
  }
  const ack = await authApi(deps, "/key-changes/ack", [["sub", claims.sub], ...changes.map((c): [string, string] => ["id", c.id])]).catch(() => null);
  if (!ack?.ok) console.warn("Envi Auth didn't take the key change receipt; it will send them again");
}

// An authenticator set up before the server kept its own copy can only be read with the person's key.
async function copyAuthenticator(deps: Deps, userId: string, kek: Uint8Array) {
  const userKey = await opens(deps, userId, kek);
  if (userKey) await backfillLoginSecret(deps, userId, userKey).catch((err) => console.warn(`totp server copy for user ${userId} not stored: ${err.message}`));
}

// openAccount opens the person's key with their KEK. Someone new gets a key pair. After a password reset the
// KEK no longer fits, and only the recovery key opens the old one.
async function openAccount(deps: Deps, userId: string, kek: Uint8Array, usedRecoveryCode = false): Promise<Step> {
  if (!(await hasUserKeys(deps.db, userId))) return { userId, userKey: await newKeys(deps, userId, kek), usedRecoveryCode };
  const userKey = await opens(deps, userId, kek);
  if (userKey) return { userId, userKey, usedRecoveryCode };
  if (await neverChosePassword(deps, userId)) return { userId, userKey: await replaceKeys(deps, userId, kek), usedRecoveryCode };
  return askFor(deps, "recovery", userId, kek);
}

// Someone still on the password we made for them never saw a recovery key, so asking for it would strand them.
// While the server keeps its own copy of the data keys, a new key pair opens everything the old one did.
async function neverChosePassword(deps: Deps, userId: string): Promise<boolean> {
  const user = await deps.db.one(`SELECT password_is_default FROM users WHERE id = $1`, [userId]);
  return Boolean(user?.password_is_default) && (await phase(deps.db)) === "escrow";
}

// replaceKeys gives up the old key pair, and ends the sessions that still hold it.
async function replaceKeys(deps: Deps, userId: string, kek: Uint8Array): Promise<Uint8Array> {
  const userKey = await newKeys(deps, userId, kek);
  await endAllSessions(deps.db, userId);
  return userKey;
}

// newKeys makes a key pair and drops the recovery copy nobody has seen: the dashboard makes one and shows it next.
async function newKeys(deps: Deps, userId: string, kek: Uint8Array): Promise<Uint8Array> {
  return deps.db.transaction(async (tx) => {
    await tx.one(`SELECT id FROM users WHERE id = $1 FOR UPDATE`, [userId]);
    const { privateKey } = await createUserKeys(tx, userId, kek);
    await tx.exec(`UPDATE user_keys SET private_by_recovery = NULL WHERE user_id = $1`, [userId]);
    // The password we made opened the old key pair only.
    await tx.exec(`UPDATE users SET password_salt = NULL, auth_key_hash = NULL, password_set_at = NULL, password_is_default = false WHERE id = $1 AND password_is_default`, [userId]);
    return privateKey;
  });
}

// --- steps after Auth ----------------------------------------------------------------

type Waiting = { step: "totp" | "recovery"; userId: string; sealedKek: string };
const stepBound = (userId: string) => `auth-step|${userId}`;

// askFor holds a sign-in open for one more answer. The KEK waits sealed by the challenge, which only the browser has.
async function askFor(deps: Deps, step: Waiting["step"], userId: string, kek: Uint8Array): Promise<Step> {
  const challenge = randomToken();
  const sealed = await wrap(deriveKey(challenge, STEP_PURPOSE), kek, stepBound(userId));
  const waiting: Waiting = { step, userId, sealedKek: Buffer.from(sealed).toString("base64url") };
  await deps.redis.set(`envi-auth-step:${await sha256Hex(challenge)}`, JSON.stringify(waiting), STEP_SECONDS);
  return { challenge, step };
}

// answerStep takes an authenticator code (or the recovery key for a lost phone), or the recovery key after a
// password reset. startOver gives up on the old key: teammates share access again, and values only that key
// could open stay closed.
export async function answerStep(deps: Deps, input: { challenge: string; code: string; startOver: boolean }): Promise<Step> {
  const key = `envi-auth-step:${await sha256Hex(input.challenge)}`;
  const stored = await deps.redis.get(key);
  if (!stored) throw new Expired("this sign-in has expired; start again");
  const { step, userId, sealedKek } = JSON.parse(stored) as Waiting;
  const kek = await unwrap(deriveKey(input.challenge, STEP_PURPOSE), Buffer.from(sealedKek, "base64url"), stepBound(userId));
  const spend = async () => {
    if (!(await claimOnce(deps.redis, `${key}:take`, STEP_SECONDS))) throw new Expired("this sign-in has expired; start again");
    await deps.redis.del(key);
  };

  if (step === "totp") {
    const done = await checkLoginTotp(deps, userId, input.code);
    await spend();
    if (done.userKey) await rewrapUserKey(deps.db, userId, done.userKey, kek);
    return openAccount(deps, userId, kek, done.usedRecoveryCode);
  }
  if (input.startOver) {
    await spend();
    return { userId, userKey: await replaceKeys(deps, userId, kek), usedRecoveryCode: false };
  }
  const userKey = await openWithRecoveryKey(deps.db, userId, input.code);
  await spend();
  await rewrapUserKey(deps.db, userId, userKey, kek);
  return { userId, userKey, usedRecoveryCode: false };
}

// --- while signed in -----------------------------------------------------------------

// stillAllowed asks Auth whether a session may go on: the account is active, and it wasn't signed out
// everywhere since `since`. When Auth can't be reached the session goes on, so an outage there doesn't
// sign everyone out here; the next refresh asks again.
export async function stillAllowed(deps: Deps, userId: string, since: Date | null): Promise<boolean> {
  const user = await deps.db.one(`SELECT auth_id FROM users WHERE id = $1`, [userId]);
  if (!user?.auth_id) return true;
  try {
    const response = await authApi(deps, "/account-status", [["sub", user.auth_id as string]]);
    if (!response.ok) throw new Error(`status ${response.status}`);
    const status = (await response.json()) as { active: boolean; sessions_valid_after: number };
    return status.active && (!since || since.getTime() >= status.sessions_valid_after * 1000);
  } catch (err) {
    console.error(`Envi Auth account check failed: ${(err as Error).message}`);
    return true;
  }
}

// signOut ends the person's Auth session too, so signing out here leaves nothing open on a shared computer.
export async function signOut(deps: Deps, authToken: string): Promise<void> {
  const response = await authApi(deps, "/revoke", [["token", authToken], ["session", "1"]]).catch(() => null);
  if (!response?.ok) console.warn("Envi Auth sign-out failed");
}
