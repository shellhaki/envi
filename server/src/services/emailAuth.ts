// Email-first sign-in: the address decides the path, and no password is ever entered to sign in.
//
// A new address sets a password (making the key pair), proves its inbox with an emailed code, then
// enrolls two-step sign-in before its first session exists. An existing address proves its inbox with
// an emailed code, then its authenticator only when two-step sign-in is on for it.

import { equalHex, randomToken, sha256Hex } from "../crypto";
import type { Deps } from "../deps";
import { Conflict, Forbidden } from "../errors";
import { checkLoginCode, claimOnce, hasAccount, sendLoginCode } from "./login";
import { authKeyHash, decode, Expired, type Kdf, type NewPassword, passwordLoginParams, storePassword } from "./passwords";
import { deriveKey, unwrap, wrap } from "../envelope";
import { createUserKeys, openUserKey } from "./keys";
import { backfillLoginSecret, checkLoginTotp, confirmPendingSecret, startTotp, totpEnabled } from "./twoFactor";

const CHALLENGE_SECONDS = 10 * 60;

type Stage = "signup-email" | "signup-totp" | "login-totp";
// pendingSealed holds the staged password material for a sign-up that has not yet proved its
// inbox, sealed under a key derived from the challenge token itself, so the staging store
// alone cannot open it. It exists only until the emailed code checks out; no account, password
// or keys are written before then. userId is set once the account exists.
type Challenge = { userId?: string; email: string; stage: Stage; pendingSealed?: string };

const PENDING_PURPOSE = "envi/signup-pending/v1";
const pendingBound = (email: string) => `signup-pending|${email}`;
const textEncoder = new TextEncoder();

// addressStatus tells the sign-in page which path an address takes. Answering whether the address is
// new reveals account existence to anyone typing emails; that is accepted (the page cannot route
// otherwise). Password presence and its salt are revealed the same way, for the same reason: the page
// cannot route legacy password accounts to the password bridge without them, and a salt is not secret.
// Nothing else is carried: a passwordless address gets password: false and no salt or settings.
export async function addressStatus(deps: Deps, rawEmail: string): Promise<{ isNew: boolean; password: boolean; salt?: string; kdf?: Kdf }> {
  const params = await passwordLoginParams(deps, rawEmail);
  return { isNew: !(await hasAccount(deps, rawEmail)), password: params !== null, ...(params ?? {}) };
}

// startSignup stages a new account's password material and emails its first code. Nothing is
// written for the address yet: knowing someone's email must not squat a passwordless or OAuth
// account, lock its owner out, or replace its keys before the inbox is proved. The account, the
// stored password and the key pair are made in verifySignupCode, after checkLoginCode succeeds,
// and the recovery key is shown then. An address with a password already signs in instead.
export async function startSignup(deps: Deps, rawEmail: string, next: NewPassword): Promise<{ challenge: string; recoveryKey: string }> {
  const email = rawEmail.trim().toLowerCase();
  decode(next.kek, 32, "kek"); // shape only; the full validation happens at commit, in storePassword
  decode(next.salt, 16, "salt");
  await authKeyHash(next.authKey);
  const existing = await deps.db.one(`SELECT auth_key_hash FROM users WHERE lower(email) = $1`, [email]);
  if (existing?.auth_key_hash) throw new Conflict("an account with this email already exists; sign in instead");
  const challenge = await makeChallenge(deps, { email, stage: "signup-email" }, next);
  await sendLoginCode(deps, email);
  return { challenge, recoveryKey: "" };
}

export type SignupVerified = { challenge: string; secret: string; uri: string; recoveryKey: string };

// verifySignupCode is the second step: the emailed code, proving the inbox. It keeps the pending
// authenticator secret for the QR code the last step scans.
export async function verifySignupCode(deps: Deps, challenge: string, code: string, kek: string): Promise<SignupVerified> {
  const [key, state] = await readChallenge(deps, challenge);
  if (state.stage !== "signup-email") throw new Expired("this sign-up already proved its email; continue with the authenticator");
  if (!state.pendingSealed) throw new Expired("this sign-up has expired; start again");
  const pending = await openPending(challenge, state);
  // The KEK must be the staged one before the code is spent, so a wrong KEK leaves the code usable.
  const stagedKek = decode(pending.kek, 32, "kek");
  const suppliedKek = decode(kek, 32, "kek");
  if (!equalHex(Buffer.from(stagedKek).toString("hex"), Buffer.from(suppliedKek).toString("hex"))) {
    throw new Forbidden("this account has no key");
  }
  // Inbox proof first: only now may anything be written for this address. checkLoginCode creates
  // the bare account when it has none yet, as an ordinary sign-in would.
  const userId = await checkLoginCode(deps, state.email, code);
  if (!(await claimOnce(deps.redis, `${key}:take:signup-email`, CHALLENGE_SECONDS))) {
    throw new Expired("this sign-up has expired; start again");
  }
  const recoveryKey = await deps.db.transaction(async (tx) => {
    const existing = await tx.one(`SELECT auth_key_hash FROM users WHERE id = $1 FOR UPDATE`, [userId]);
    if (!existing) throw new Forbidden("this account has no key");
    // Never overwrite a password (or, with it, the keys) that appeared since staging began.
    if (existing.auth_key_hash) throw new Conflict("an account with this email already exists; sign in instead");
    await storePassword(tx, userId, pending);
    return (await createUserKeys(tx, userId, stagedKek)).recoveryKey;
  });
  const { secret, uri } = await startTotp(deps, userId);
  await deps.redis.set(key, JSON.stringify({ userId, email: state.email, stage: "signup-totp" satisfies Stage }), CHALLENGE_SECONDS);
  return { challenge, secret, uri, recoveryKey };
}

// confirmSignupTotp is the last step: a code from the new authenticator. It returns the account key
// for the first session, which the route starts holding it.
export async function confirmSignupTotp(deps: Deps, challenge: string, code: string, kek: string): Promise<{ userId: string; userKey: Uint8Array }> {
  const [key, state] = await readChallenge(deps, challenge);
  if (state.stage !== "signup-totp") throw new Expired("prove the emailed code first");
  if (!state.userId) throw new Expired("this sign-up has expired; start again");
  const userKey = await openUserKey(deps.db, state.userId, decode(kek, 32, "kek"));
  if (!userKey) throw new Forbidden("this account has no key");
  await confirmPendingSecret(deps, state.userId, userKey, code);
  if (!(await claimOnce(deps.redis, `${key}:take:signup-totp`, CHALLENGE_SECONDS))) {
    throw new Expired("this sign-in has expired; start again");
  }
  await deps.redis.del(key);
  return { userId: state.userId, userKey };
}

// startLoginChallenge holds an existing account between its emailed code and its authenticator code.
export async function startLoginChallenge(deps: Deps, userId: string, email: string): Promise<string> {
  return makeChallenge(deps, { userId, email, stage: "login-totp" });
}

export type LoginTotp = { userId: string; userKey: Uint8Array | null; usedRecoveryCode: boolean };

// verifyLoginTotp finishes an existing account's sign-in: an authenticator code, or the recovery key
// (or an old recovery code) for a lost phone, which turns two-step sign-in off.
export async function verifyLoginTotp(deps: Deps, challenge: string, code: string): Promise<LoginTotp> {
  const [key, state] = await readChallenge(deps, challenge);
  if (state.stage !== "login-totp") throw new Expired("prove the emailed code first");
  if (!state.userId) throw new Expired("this sign-in has expired; start again");
  const done = await checkLoginTotp(deps, state.userId, code);
  if (!(await claimOnce(deps.redis, `${key}:take:login-totp`, CHALLENGE_SECONDS))) {
    throw new Expired("this sign-in has expired; start again");
  }
  await deps.redis.del(key);
  return { userId: state.userId, ...done };
}

const PASSWORD_LOGIN_FAILED = "Email or password didn't work. Check both and try again.";

// passwordLogin is the password bridge for legacy accounts locked out of passwordless sign-in: an
// authenticator enrolled before passwordless sign-in has only the userKey-sealed secret, so the
// login-totp challenge accepts just the recovery key. Proving the password (the client-derived KEK
// opens the user key, as in setPassword and confirmSignupTotp) backfills the server-sealed copy, and
// the ordinary login-totp challenge then works. Every failure names neither the email nor the
// password as the wrong part.
export async function passwordLogin(deps: Deps, email: string, kekB64: string): Promise<{ userId: string; userKey: Uint8Array; challenge: string | null }> {
  const normalizedEmail = email.trim().toLowerCase();
  const user = await deps.db.one(`SELECT id, auth_key_hash FROM users WHERE lower(email) = $1`, [normalizedEmail]);
  if (!user || !user.auth_key_hash) throw new Forbidden(PASSWORD_LOGIN_FAILED);
  const userId = user.id as string;
  const kek = decode(kekB64, 32, "kek");
  let userKey: Uint8Array | null;
  try {
    userKey = await openUserKey(deps.db, userId, kek);
  } catch (err) {
    if (err instanceof Forbidden) throw new Forbidden(PASSWORD_LOGIN_FAILED);
    throw err;
  }
  if (!userKey) throw new Forbidden(PASSWORD_LOGIN_FAILED);
  try {
    await backfillLoginSecret(deps, userId, userKey);
  } catch (err) {
    console.warn(`totp server copy for user ${userId} not stored: ${(err as Error).message}`);
  }
  const challenge = (await totpEnabled(deps.db, userId))
    ? await startLoginChallenge(deps, userId, normalizedEmail)
    : null;
  return { userId, userKey, challenge };
}

async function makeChallenge(deps: Deps, state: Challenge, pending?: NewPassword): Promise<string> {
  const challenge = randomToken();
  const stored = pending
    ? { ...state, pendingSealed: Buffer.from(await wrap(deriveKey(challenge, PENDING_PURPOSE), textEncoder.encode(JSON.stringify(pending)), pendingBound(state.email))).toString("base64url") }
    : state;
  await deps.redis.set(`email:challenge:${await sha256Hex(challenge)}`, JSON.stringify(stored), CHALLENGE_SECONDS);
  return challenge;
}

async function openPending(challenge: string, state: Challenge): Promise<NewPassword> {
  try {
    const plain = await unwrap(deriveKey(challenge, PENDING_PURPOSE), Buffer.from(state.pendingSealed!, "base64url"), pendingBound(state.email));
    return JSON.parse(new TextDecoder().decode(plain)) as NewPassword;
  } catch {
    throw new Expired("this sign-up has expired; start again");
  }
}

async function readChallenge(deps: Deps, challenge: string): Promise<[string, Challenge]> {
  const key = `email:challenge:${await sha256Hex(challenge)}`;
  const stored = await deps.redis.get(key);
  if (!stored) throw new Expired("this sign-in has expired; start again");
  return [key, JSON.parse(stored) as Challenge];
}
