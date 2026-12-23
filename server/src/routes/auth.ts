import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../deps";
import { clientIp, fail, isEmail, readBody, throttled, tooMany, type Ctx } from "../http";
import { Conflict, Forbidden, Invalid, RateLimited } from "../errors";
import { authenticateKey } from "../services/apiKeys";
import { approveDeviceLogin, denyDeviceLogin, DevicePending, DEVICE_CODE_SECONDS, DEVICE_POLL_SECONDS, finishDeviceLogin, startDeviceLogin } from "../services/device";
import * as emailAuth from "../services/emailAuth";
import * as enviAuth from "../services/enviAuth";
import { checkLoginCode, hasAccount, sendLoginCode } from "../services/login";
import * as oauth from "../services/oauth";
import * as passwords from "../services/passwords";
import { endSession, refreshSession, startSession, tokensReply } from "../services/sessions";
import { deviceTrusted, totpEnabled, trustDevice } from "../services/twoFactor";

const usesPassword = (c: Ctx) => fail(c, 404, "password_sign_in", "this instance signs in with a password: POST /auth/password");

// POST /auth/request-otp {email}
export async function requestLoginCode(c: Ctx) {
  if (c.env.deps.users) return usesPassword(c);
  // Per-IP cap on top of the per-email one in sendLoginCode, so one caller cannot mail codes
  // to unlimited addresses.
  if (await throttled(c, `request-otp:${clientIp(c)}`, 120, 60 * 60)) return tooMany(c);
  const body = await readBody(c, { email: "string" });
  if (!body || !isEmail(body.email)) return fail(c, 400, "invalid_request", "valid email required");
  try {
    await sendLoginCode(c.env.deps, body.email);
  } catch (err) {
    console.error(`otp delivery failed: ${(err as Error).message}`);
    if (err instanceof RateLimited) return fail(c, 429, "rate_limited", "too many OTP requests");
    return fail(c, 500, "delivery_failed", "unable to send code");
  }
  return c.body(null, 202);
}

// POST /auth/start {email}: which sign-in path an address takes. Rate limited per IP. Answering
// whether the address is new reveals account existence to anyone typing emails; that is accepted (the
// page cannot route new addresses to sign-up otherwise), and the reply carries nothing else.
export async function startLogin(c: Ctx) {
  if (c.env.deps.users) return passwordsOff(c);
  if (await throttled(c, `start:${clientIp(c)}`, 120, 60 * 60)) return tooMany(c);
  const body = await readBody(c, { email: "string" });
  if (!body || !isEmail(body.email)) return fail(c, 400, "invalid_request", "valid email required");
  return c.json(await emailAuth.addressStatus(c.env.deps, body.email));
}

// POST /auth/sign-up {email, salt, kdf_*, auth_key, kek}: stages a new account's password material
// and emails its first code; nothing is written for the address until the code proves the inbox.
// Answers with the challenge for the code step. The recovery key is shown once, at the code step.
export async function signUp(c: Ctx) {
  if (c.env.deps.users) return passwordsOff(c);
  if (await throttled(c, `signup:${clientIp(c)}`, 60, 15 * 60)) return tooMany(c);
  const body = await readBody(c, { ...NEW_PASSWORD, email: "string" });
  if (!body || !isEmail(body.email)) return fail(c, 400, "invalid_request", "valid email and the new password's keys required");
  try {
    const done = await emailAuth.startSignup(c.env.deps, body.email, newPassword(body));
    return c.json({ challenge: done.challenge, next: "email_code", ...(done.recoveryKey ? { recovery_key: done.recoveryKey } : {}) });
  } catch (err) {
    if (err instanceof Conflict) return fail(c, 409, "account_exists", err.message);
    return passwordFailure(c, err);
  }
}

// POST /auth/sign-up/verify {challenge, code, kek}: the emailed code, proving the inbox. Answers with
// the challenge for the authenticator step plus the new secret and its otpauth:// link for the QR code.
export async function verifySignUp(c: Ctx) {
  if (c.env.deps.users) return passwordsOff(c);
  if (await throttled(c, `signup-verify:${clientIp(c)}`, 120, 15 * 60)) return tooMany(c);
  const body = await readBody(c, { challenge: "string", code: "string", kek: "string" });
  if (!body?.challenge || !body.code || !body.kek) return fail(c, 400, "invalid_request", "challenge, code and kek required");
  try {
    const done = await emailAuth.verifySignupCode(c.env.deps, body.challenge, body.code, body.kek);
    return c.json({ challenge: done.challenge, next: "totp", secret: done.secret, uri: done.uri, recovery_key: done.recoveryKey });
  } catch (err) {
    if (err instanceof Conflict) return fail(c, 409, "account_exists", err.message);
    if (err instanceof passwords.Expired) return passwordFailure(c, err);
    if (err instanceof Forbidden) return fail(c, 401, "invalid_code", err.message);
    if (err instanceof Invalid || err instanceof RateLimited) return passwordFailure(c, err);
    return fail(c, 401, "invalid_code", "invalid or expired code");
  }
}

// POST /auth/sign-up/totp {challenge, code, kek}: a code from the new authenticator. Starts the first
// session, holding the new key.
export async function confirmSignUpTotp(c: Ctx) {
  if (c.env.deps.users) return passwordsOff(c);
  if (await throttled(c, `signup-totp:${clientIp(c)}`, 120, 15 * 60)) return tooMany(c);
  const body = await readBody(c, { challenge: "string", code: "string", kek: "string" });
  if (!body?.challenge || !body.code || !body.kek) return fail(c, 400, "invalid_request", "challenge, code and kek required");
  try {
    const done = await emailAuth.confirmSignupTotp(c.env.deps, body.challenge, body.code, body.kek);
    return signedInReply(c, done.userId, done.userKey);
  } catch (err) {
    if (err instanceof passwords.Expired) return passwordFailure(c, err);
    if (err instanceof Forbidden) return fail(c, 401, "invalid_code", err.message);
    if (err instanceof Invalid || err instanceof RateLimited) return passwordFailure(c, err);
    return fail(c, 401, "invalid_code", "invalid or expired code");
  }
}

// POST /auth/verify-otp {email, code, device_token?}: the emailed code. New addresses sign up first, so
// this step answers 404 for them. With two-step sign-in on (and no remembered device) it answers
// {challenge, next: "totp"} instead of tokens: no session exists yet.
export async function verifyLoginCode(c: Ctx) {
  if (c.env.deps.users) return usesPassword(c);
  // Per-IP throttle before the account check, so this handler is not an unthrottled
  // account-existence oracle (the 404 below) or a free OTP guessing endpoint.
  if (await throttled(c, `otp-verify:${clientIp(c)}`, 120, 15 * 60)) return tooMany(c);
  const body = await readBody(c, { email: "string", code: "string", device_token: "string" });
  if (!body || !isEmail(body.email) || !body.code) return fail(c, 400, "invalid_request", "email and code required");
  if (!(await hasAccount(c.env.deps, body.email))) {
    return fail(c, 404, "account_not_found", "no account uses this email; start from the sign-in page to make one");
  }
  let userId: string;
  try {
    userId = await checkLoginCode(c.env.deps, body.email, body.code);
  } catch (err) {
    if (err instanceof RateLimited) return fail(c, 429, "rate_limited", "too many attempts; request a new code");
    return fail(c, 401, "invalid_code", "invalid or expired OTP");
  }
  if ((await totpEnabled(c.env.deps.db, userId)) && !(await deviceTrusted(c.env.deps.db, userId, body.device_token))) {
    return c.json({ challenge: await emailAuth.startLoginChallenge(c.env.deps, userId, body.email.trim().toLowerCase()), next: "totp" });
  }
  return c.json(tokensReply(await startSession(c.env.deps.db, userId)));
}

// POST /auth/verify-totp {challenge, code, remember_device}: the authenticator code for an existing
// account, or the recovery key (for a lost phone, which turns two-step sign-in off). With
// remember_device, and the person's setting on, the reply carries a device_token.
export async function verifyLoginTotp(c: Ctx) {
  if (c.env.deps.users) return usesPassword(c);
  if (await throttled(c, `verify-totp:${clientIp(c)}`, 120, 15 * 60)) return tooMany(c);
  const body = await readBody(c, { challenge: "string", code: "string", remember_device: "boolean" });
  if (!body?.challenge || !body.code) return fail(c, 400, "invalid_request", "challenge and code required");
  const deps = c.env.deps;
  try {
    const done = await emailAuth.verifyLoginTotp(deps, body.challenge, body.code);
    const remember = body.remember_device && !done.usedRecoveryCode
      && Boolean((await deps.db.one(`SELECT remember_devices FROM users WHERE id = $1`, [done.userId]))?.remember_devices);
    const extra: Record<string, unknown> = { used_recovery_code: done.usedRecoveryCode };
    if (remember) extra.device_token = await trustDevice(deps.db, done.userId);
    return signedInReply(c, done.userId, done.userKey, extra);
  } catch (err) {
    if (err instanceof passwords.Expired) return fail(c, 401, "expired", err.message);
    if (err instanceof Forbidden) return fail(c, 401, "invalid_code", err.message);
    if (err instanceof Invalid || err instanceof RateLimited) return passwordFailure(c, err);
    throw err;
  }
}

// POST /auth/password-login {email, kek}: the password bridge for legacy accounts whose
// authenticator predates passwordless sign-in. A correct password opens the account key, backfills
// the server-sealed authenticator copy and answers {challenge, next: "totp"} when two-step sign-in
// is on; otherwise it signs in holding the key. Every credential failure is the same generic reply.
export async function passwordLogin(c: Ctx) {
  if (c.env.deps.users) return usesPassword(c);
  const body = await readBody(c, { email: "string", kek: "string" });
  const normalizedEmail = body?.email.trim().toLowerCase() ?? "";
  if (await throttled(c, `password-login:${clientIp(c)}:${normalizedEmail}`, 15, 15 * 60)) return tooMany(c);
  if (await throttled(c, `password-login-email:${normalizedEmail}`, 15, 15 * 60)) return tooMany(c);
  if (!body || !isEmail(body.email) || !body.kek) return fail(c, 400, "invalid_request", "email and kek required");
  try {
    const done = await emailAuth.passwordLogin(c.env.deps, body.email, body.kek);
    if (done.challenge) return c.json({ challenge: done.challenge, next: "totp" });
    return signedInReply(c, done.userId, done.userKey);
  } catch (err) {
    if (err instanceof Forbidden) return fail(c, 401, "invalid_password", "Email or password didn't work. Check both and try again.");
    if (err instanceof RateLimited) return fail(c, 429, "rate_limited", err.message);
    return passwordFailure(c, err);
  }
}

const passwordsOff = (c: Ctx) => fail(c, 404, "not_found", "this instance signs in with a password: POST /auth/password");

// The fields a device sends for a new password: salt and Argon2id settings it used, and the two keys.
const NEW_PASSWORD = { salt: "string", kdf_memory: "number", kdf_passes: "number", kdf_parallelism: "number", auth_key: "string", kek: "string" } as const;
type NewPasswordBody = { salt: string; kdf_memory: number; kdf_passes: number; kdf_parallelism: number; auth_key: string; kek: string };

function newPassword(body: NewPasswordBody): passwords.NewPassword {
  return {
    salt: body.salt,
    kdf: { memory: body.kdf_memory, passes: body.kdf_passes, parallelism: body.kdf_parallelism },
    authKey: body.auth_key,
    kek: body.kek,
  };
}

// passwordFailure turns the errors of the password steps into replies. Anything else is rethrown.
function passwordFailure(c: Ctx, err: unknown) {
  if (err instanceof RateLimited) return fail(c, 429, "rate_limited", err.message);
  if (err instanceof passwords.Expired) return fail(c, 401, "expired", err.message);
  if (err instanceof Invalid) return fail(c, 400, "invalid_request", err.message);
  if (err instanceof Forbidden) return fail(c, 403, "forbidden", err.message);
  throw err;
}

// signedInReply starts a session holding the user's key and, when they asked for it and their settings
// allow it, remembers this device.
async function signedInReply(c: Ctx, userId: string, userKey: Uint8Array | null, extra: Record<string, unknown> = {}) {
  const deps = c.env.deps;
  const tokens = tokensReply(await startSession(deps.db, userId, { userKey }));
  return c.json({ ...tokens, two_factor: await totpEnabled(deps.db, userId), ...extra });
}

// GitHub sign-in is off on users-file instances (their admin owns the user list) and wherever the
// client id or secret is unset.
const githubOff = (c: Ctx) => fail(c, 404, "not_found", "GitHub sign-in is not turned on for this instance");

// POST /auth/github/start {next?}: the GitHub page that starts sign-in. The state it carries is
// single-use and remembers where to land.
export async function startGitHub(c: Ctx) {
  if (!oauth.githubEnabled(c.env.deps)) return githubOff(c);
  if (await throttled(c, `github:${clientIp(c)}`, 60, 15 * 60)) return tooMany(c);
  const body = await readBody(c, { next: "string" });
  return c.json({ url: await oauth.startGitHub(c.env.deps, body?.next ?? "") });
}

// POST /auth/github/callback {code, state}: trades GitHub's one-time code for a session, creating the
// account when the verified email is new. Password accounts keep their password.
export async function finishGitHub(c: Ctx) {
  if (!oauth.githubEnabled(c.env.deps)) return githubOff(c);
  if (await throttled(c, `github-callback:${clientIp(c)}`, 120, 15 * 60)) return tooMany(c);
  const body = await readBody(c, { code: "string", state: "string" });
  if (!body?.code || !body?.state) return fail(c, 400, "invalid_request", "code and state required");
  try {
    const { reply, next } = await oauth.finishGitHub(c.env.deps, body.code, body.state);
    return c.json({ ...reply, next });
  } catch (err) {
    if (err instanceof oauth.PasswordNeeded) return fail(c, 409, "password_required", "this account signs in with its password; use it instead of GitHub");
    if (err instanceof Invalid) return fail(c, 401, "invalid_code", err.message);
    throw err;
  }
}

// POST /me/password {salt, kdf_*, auth_key, kek, current_auth_key, current_kek} on Envi Cloud: sets a first
// password (making the key pair and a recovery key) or changes it. Answers with new tokens whose session
// holds the key, and the recovery key when one was made.
export async function setAccountPassword(c: Ctx) {
  if (await throttled(c, `password-change:${c.get("userId")}`, 20, 15 * 60)) return tooMany(c);
  const body = await readBody(c, { ...NEW_PASSWORD, current_auth_key: "string", current_kek: "string" });
  if (!body) return fail(c, 400, "invalid_request", "salt, kdf settings, auth_key and kek required");
  try {
    const result = await passwords.setPassword(c.env.deps, c.get("userId"), newPassword(body), {
      authKey: body.current_auth_key, kek: body.current_kek,
    }, c.get("userKey") ?? null);
    return signedInReply(c, c.get("userId"), result.userKey, result.recoveryKey ? { recovery_key: result.recoveryKey } : {});
  } catch (err) {
    if (err instanceof Forbidden) return fail(c, 403, "wrong_password", "the current password is wrong");
    return passwordFailure(c, err);
  }
}

// POST /auth/password-setup {token}: opens a set-password link: the email and the default password, once.
export async function openPasswordLink(c: Ctx) {
  if (c.env.deps.users) return passwordsOff(c);
  if (await throttled(c, `setup:${clientIp(c)}`, 60, 60 * 60)) return tooMany(c);
  const body = await readBody(c, { token: "string" });
  if (!body || !/^[0-9a-f]{64}$/.test(body.token)) return fail(c, 400, "invalid_request", "token required");
  try {
    const opened = await passwords.revealSetup(c.env.deps, body.token);
    c.header("Cache-Control", "no-store");
    return c.json(opened);
  } catch (err) {
    return passwordFailure(c, err);
  }
}

// POST /auth/password-setup/new-link {email}: emails a link to someone without a password of their own.
export async function newPasswordLink(c: Ctx) {
  if (c.env.deps.users) return passwordsOff(c);
  if (await throttled(c, `newlink:${clientIp(c)}`, 20, 60 * 60)) return tooMany(c);
  const body = await readBody(c, { email: "string" });
  if (!body || !isEmail(body.email)) return fail(c, 400, "invalid_request", "valid email required");
  try {
    await passwords.sendNewLink(c.env.deps, body.email);
  } catch (err) {
    if (err instanceof RateLimited) return fail(c, 429, "rate_limited", err.message);
    console.error(`password link failed: ${(err as Error).message}`);
    return fail(c, 500, "delivery_failed", "unable to send the link");
  }
  return c.body(null, 202);
}

// POST /auth/recover/start {email}: emails a code to reset a forgotten password.
export async function startRecovery(c: Ctx) {
  if (c.env.deps.users) return passwordsOff(c);
  if (await throttled(c, `recover:${clientIp(c)}`, 20, 60 * 60)) return tooMany(c);
  const body = await readBody(c, { email: "string" });
  if (!body || !isEmail(body.email)) return fail(c, 400, "invalid_request", "valid email required");
  try {
    await passwords.startRecovery(c.env.deps, body.email);
  } catch (err) {
    if (err instanceof RateLimited) return fail(c, 429, "rate_limited", "too many codes asked for; wait an hour");
    console.error(`recovery code failed: ${(err as Error).message}`);
    return fail(c, 500, "delivery_failed", "unable to send the code");
  }
  return c.body(null, 202);
}

// POST /auth/recover {email, code, recovery_key, two_factor_code, salt, kdf_*, auth_key, kek}
export async function recover(c: Ctx) {
  if (c.env.deps.users) return passwordsOff(c);
  if (await throttled(c, `recover:${clientIp(c)}`, 20, 60 * 60)) return tooMany(c);
  const body = await readBody(c, { ...NEW_PASSWORD, email: "string", code: "string", recovery_key: "string", two_factor_code: "string" });
  if (!body || !isEmail(body.email) || !body.code) return fail(c, 400, "invalid_request", "email, code and the new password's keys required");
  try {
    const recoveryKey = await passwords.recoverAccount(c.env.deps, {
      email: body.email, code: body.code, recoveryKey: body.recovery_key, twoFactorCode: body.two_factor_code, next: newPassword(body),
    });
    return c.json({ recovery_key: recoveryKey });
  } catch (err) {
    if (err instanceof RateLimited || err instanceof passwords.Expired || err instanceof Invalid || err instanceof Forbidden) return passwordFailure(c, err);
    return fail(c, 401, "invalid_code", "invalid or expired code");
  }
}

// --- sign in with Envi Auth (Envi Cloud) ---------------------------------------------------

// oldSignIn closes the sign-in Envi Auth replaced: left open, an emailed code alone would go around it.
export const oldSignIn: MiddlewareHandler<AppEnv> = async (c, next) =>
  enviAuth.enviAuthOn(c.env.deps) ? fail(c, 410, "use_envi_auth", "sign in through your browser. In a terminal, run: envi auth") : next();

const enviAuthOff = (c: Ctx) => fail(c, 404, "not_found", "this instance doesn't use Envi Auth");

// POST /auth/envi/start {next, origin}: the Envi Auth page that signs someone in, and the state that proves
// the same browser came back.
export async function startEnviAuth(c: Ctx) {
  if (!enviAuth.enviAuthOn(c.env.deps)) return enviAuthOff(c);
  if (await throttled(c, `envi-auth:${clientIp(c)}`, 120, 15 * 60)) return tooMany(c);
  const body = await readBody(c, { next: "string", origin: "string" });
  return c.json(await enviAuth.startSignIn(c.env.deps, { next: body?.next ?? "", origin: body?.origin ?? "" }));
}

// POST /auth/envi/finish {code, state, device_token}: tokens, or {challenge, next_step} when an authenticator
// code or the recovery key is still needed.
export async function finishEnviAuth(c: Ctx) {
  if (!enviAuth.enviAuthOn(c.env.deps)) return enviAuthOff(c);
  if (await throttled(c, `envi-auth-finish:${clientIp(c)}`, 120, 15 * 60)) return tooMany(c);
  const body = await readBody(c, { code: "string", state: "string", device_token: "string" });
  if (!body?.code || !body.state) return fail(c, 400, "invalid_request", "code and state required");
  try {
    const { result, next, authToken } = await enviAuth.finishSignIn(c.env.deps, { code: body.code, state: body.state, deviceToken: body.device_token });
    return await stepReply(c, result, { next, auth_token: authToken });
  } catch (err) {
    return passwordFailure(c, err);
  }
}

// POST /auth/envi/step {challenge, code, start_over, remember_device}: the authenticator code, or the recovery
// key. start_over makes a new key pair for someone who lost the recovery key.
export async function answerEnviAuth(c: Ctx) {
  if (!enviAuth.enviAuthOn(c.env.deps)) return enviAuthOff(c);
  if (await throttled(c, `envi-auth-step:${clientIp(c)}`, 60, 15 * 60)) return tooMany(c);
  const body = await readBody(c, { challenge: "string", code: "string", start_over: "boolean", remember_device: "boolean" });
  if (!body?.challenge || (!body.code && !body.start_over)) return fail(c, 400, "invalid_request", "challenge and code required");
  const deps = c.env.deps;
  try {
    const result = await enviAuth.answerStep(deps, { challenge: body.challenge, code: body.code, startOver: body.start_over });
    const extra: Record<string, unknown> = {};
    if ("userKey" in result) {
      extra.used_recovery_code = result.usedRecoveryCode;
      const allowed = body.remember_device && !result.usedRecoveryCode && (await totpEnabled(deps.db, result.userId))
        && (await deps.db.one(`SELECT remember_devices FROM users WHERE id = $1`, [result.userId]))?.remember_devices;
      if (allowed) extra.device_token = await trustDevice(deps.db, result.userId);
    }
    return await stepReply(c, result, extra);
  } catch (err) {
    return passwordFailure(c, err);
  }
}

const stepReply = (c: Ctx, result: enviAuth.Step, extra: Record<string, unknown>) =>
  "userKey" in result ? signedInReply(c, result.userId, result.userKey, extra) : c.json({ challenge: result.challenge, next_step: result.step, ...extra });

// POST /auth/refresh {refresh_token}
export async function refresh(c: Ctx) {
  if (await throttled(c, `refresh:${clientIp(c)}`, 3000, 60 * 60)) return tooMany(c);
  const body = await readBody(c, { refresh_token: "string" });
  if (!body?.refresh_token) return fail(c, 400, "invalid_request", "refresh_token required");
  const deps = c.env.deps;
  try {
    const { userId, startedAt, fromApiKey, ...tokens } = await refreshSession(deps.db, body.refresh_token);
    // Signing out everywhere at Envi Auth leaves API keys alone; disabling the account does not.
    if (enviAuth.enviAuthOn(deps) && !(await enviAuth.stillAllowed(deps, userId, fromApiKey ? null : startedAt))) {
      await endSession(deps.db, tokens.refresh);
      return fail(c, 401, "invalid_token", "this sign-in was ended at Envi Auth");
    }
    return c.json(tokensReply(tokens));
  } catch {
    return fail(c, 401, "invalid_token", "invalid refresh token");
  }
}

// POST /auth/logout {refresh_token, auth_token?}: with the auth_token from an Envi Auth sign-in, that ends too.
export async function logout(c: Ctx) {
  if (await throttled(c, `logout:${clientIp(c)}`, 3000, 60 * 60)) return tooMany(c);
  const body = await readBody(c, { refresh_token: "string", auth_token: "string" });
  if (!body?.refresh_token) return fail(c, 400, "invalid_request", "refresh_token required");
  if (body.auth_token && enviAuth.enviAuthOn(c.env.deps)) await enviAuth.signOut(c.env.deps, body.auth_token);
  try {
    await endSession(c.env.deps.db, body.refresh_token);
  } catch {
    return fail(c, 401, "invalid_token", "invalid refresh token");
  }
  return c.body(null, 204);
}

// POST /auth/api-key {key} trades a personal API key for a session capped at the key's permission.
export async function exchangeApiKey(c: Ctx) {
  if (await throttled(c, `apikey:${clientIp(c)}`, 60, 60 * 60)) return tooMany(c);
  const body = await readBody(c, { key: "string" });
  if (!body?.key) return fail(c, 400, "invalid_request", "key required");
  const key = await authenticateKey(c.env.deps.db, body.key);
  if (!key) return fail(c, 401, "invalid_key", "invalid or expired api key");
  if (enviAuth.enviAuthOn(c.env.deps) && !(await enviAuth.stillAllowed(c.env.deps, key.userId, null))) return fail(c, 401, "invalid_key", "this account is disabled");
  return c.json(tokensReply(await startSession(c.env.deps.db, key.userId, { permission: key.permission, apiKeyId: key.keyId, userKey: key.userKey })));
}

// POST /auth/device/code, called by the CLI to start a browser login.
export async function startDevice(c: Ctx) {
  // Each call stores a row, so callers without a session are held to a few an hour.
  if (await throttled(c, `device:${clientIp(c)}`, 30, 60 * 60)) return tooMany(c);
  let codes;
  try {
    codes = await startDeviceLogin(c.env.deps.db);
  } catch {
    return fail(c, 500, "server_error", "unable to start device authorization");
  }
  const page = c.env.deps.config.webUrl.replace(/\/+$/, "") + "/device";
  return c.json({
    device_code: codes.deviceCode,
    user_code: codes.userCode,
    verification_uri: page,
    verification_uri_complete: `${page}?code=${encodeURIComponent(codes.userCode)}`,
    expires_in: DEVICE_CODE_SECONDS,
    interval: DEVICE_POLL_SECONDS,
  });
}

const deviceMessages: Record<string, string> = {
  authorization_pending: "waiting for you to approve the code in your browser",
  slow_down: "polling too fast",
  access_denied: "the request was denied",
  expired_token: "the code expired",
};

// POST /auth/device/token {device_code, client_crypto?}, polled by the CLI until the browser approves.
// With client_crypto the reply also carries the sealed private-key box and the user id, and the new
// session holds no key: the CLI opens the box itself.
export async function finishDevice(c: Ctx) {
  // The CLI polls every few seconds for up to ten minutes; this is far above that.
  if (await throttled(c, `device-poll:${clientIp(c)}`, 1200, 60 * 60)) return tooMany(c);
  const body = await readBody(c, { device_code: "string", client_crypto: "boolean" });
  if (!body?.device_code) return fail(c, 400, "invalid_request", "device_code required");
  try {
    const done = await finishDeviceLogin(c.env.deps.db, body.device_code, body.client_crypto);
    return c.json({
      ...tokensReply({ access: done.access, refresh: done.refresh }),
      ...(done.userKeySealed ? { user_id: done.userId, user_key_sealed: done.userKeySealed } : {}),
    });
  } catch (err) {
    if (err instanceof DevicePending) {
      return fail(c, 400, err.reason, deviceMessages[err.reason] ?? "device authorization not ready");
    }
    return fail(c, 400, "invalid_grant", "invalid device code");
  }
}

// POST /auth/device/approve {user_code}, clicked on the website.
export async function approveDevice(c: Ctx) {
  const body = await readBody(c, { user_code: "string" });
  if (!body?.user_code) return fail(c, 400, "invalid_request", "user_code required");
  const userId = c.get("userId");
  // User codes are short, so each account gets a handful of tries, not a search.
  if (userId && (await throttled(c, `device-approve:${userId}`, 10, 10 * 60))) return tooMany(c);
  if (!userId || !(await approveDeviceLogin(c.env.deps.db, body.user_code, userId, c.get("userKey") ?? null))) {
    return fail(c, 400, "invalid_grant", "that code is invalid or expired");
  }
  return c.body(null, 204);
}

// POST /auth/device/deny {user_code}, clicked on the website.
export async function denyDevice(c: Ctx) {
  if (await throttled(c, `device-deny:${c.get("userId") || clientIp(c)}`, 10, 10 * 60)) return tooMany(c);
  const body = await readBody(c, { user_code: "string" });
  if (!body?.user_code) return fail(c, 400, "invalid_request", "user_code required");
  if (!(await denyDeviceLogin(c.env.deps.db, body.user_code))) {
    return fail(c, 400, "invalid_grant", "that code is invalid or expired");
  }
  return c.body(null, 204);
}
