import { clientIp, fail, isEmail, readBody, throttled, tooMany, type Ctx } from "../http";
import { Forbidden, Invalid, RateLimited } from "../errors";
import { authenticateKey } from "../services/apiKeys";
import { approveDeviceLogin, denyDeviceLogin, DevicePending, DEVICE_CODE_SECONDS, DEVICE_POLL_SECONDS, finishDeviceLogin, startDeviceLogin } from "../services/device";
import { checkLoginCode, sendLoginCode } from "../services/login";
import * as oauth from "../services/oauth";
import * as passwords from "../services/passwords";
import { endSession, refreshSession, startSession, tokensReply } from "../services/sessions";
import { totpEnabled, trustDevice } from "../services/twoFactor";

const usesPassword = (c: Ctx) => fail(c, 404, "password_sign_in", "this instance signs in with a password: POST /auth/password");

// POST /auth/request-otp {email}
export async function requestLoginCode(c: Ctx) {
  if (c.env.deps.users) return usesPassword(c);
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

// POST /auth/verify-otp {email, code}
export async function verifyLoginCode(c: Ctx) {
  if (c.env.deps.users) return usesPassword(c);
  const body = await readBody(c, { email: "string", code: "string" });
  if (!body || !isEmail(body.email) || !body.code) return fail(c, 400, "invalid_request", "email and code required");
  let userId: string;
  try {
    userId = await checkLoginCode(c.env.deps, body.email, body.code);
  } catch (err) {
    if (err instanceof RateLimited) return fail(c, 429, "rate_limited", "too many attempts; request a new code");
    return fail(c, 401, "invalid_code", "invalid or expired OTP");
  }
  // Checked after the code, so this answer can't be used to learn who has a password without their inbox.
  if (await passwords.hasPassword(c.env.deps, body.email)) {
    return fail(c, 409, "password_required", "this account signs in with its password, then the emailed code");
  }
  return c.json(tokensReply(await startSession(c.env.deps.db, userId)));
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

// POST /auth/prelogin {email}: the salt and Argon2id settings for this email's password.
export async function prelogin(c: Ctx) {
  if (c.env.deps.users) return passwordsOff(c);
  if (await throttled(c, `prelogin:${clientIp(c)}`, 120, 60 * 60)) return tooMany(c);
  const body = await readBody(c, { email: "string" });
  if (!body || !isEmail(body.email)) return fail(c, 400, "invalid_request", "valid email required");
  return c.json(await passwords.prelogin(c.env.deps, body.email));
}

// POST /auth/sign-in {email, auth_key}: checks the password's auth key, then emails a code.
export async function signIn(c: Ctx) {
  if (c.env.deps.users) return passwordsOff(c);
  if (await throttled(c, `signin:${clientIp(c)}`, 60, 15 * 60)) return tooMany(c);
  const body = await readBody(c, { email: "string", auth_key: "string" });
  if (!body || !isEmail(body.email) || !body.auth_key) return fail(c, 400, "invalid_request", "email and auth_key required");
  try {
    const challenge = await passwords.startSignIn(c.env.deps, body.email, body.auth_key);
    return c.json({ challenge, next: "email_code" });
  } catch (err) {
    if (err instanceof RateLimited) return fail(c, 429, "rate_limited", err.message);
    if (err instanceof Invalid || err instanceof Forbidden) return fail(c, 401, "invalid_credentials", "wrong email or password");
    console.error(`password sign-in failed: ${(err as Error).message}`);
    return fail(c, 500, "delivery_failed", "unable to send the email code");
  }
}

// POST /auth/sign-in/verify {challenge, code, kek, device_token}: the emailed code. Answers with tokens,
// or {next: "totp"} when the authenticator code comes next.
export async function verifySignIn(c: Ctx) {
  if (c.env.deps.users) return passwordsOff(c);
  if (await throttled(c, `signin-verify:${clientIp(c)}`, 120, 15 * 60)) return tooMany(c);
  const body = await readBody(c, { challenge: "string", code: "string", kek: "string", device_token: "string" });
  if (!body?.challenge || !body.code || !body.kek) return fail(c, 400, "invalid_request", "challenge, code and kek required");
  let step;
  try {
    step = await passwords.verifyEmailCode(c.env.deps, body.challenge, body.code, body.kek, body.device_token);
  } catch (err) {
    if (err instanceof RateLimited) return fail(c, 429, "rate_limited", "too many attempts; sign in again");
    if (err instanceof passwords.Expired) return fail(c, 401, "expired", err.message);
    if (err instanceof Invalid || err instanceof Forbidden) return fail(c, 401, "invalid_credentials", "wrong email or password");
    return fail(c, 401, "invalid_code", "invalid or expired code");
  }
  if (step.next === "totp") return c.json({ challenge: body.challenge, next: "totp" });
  return signedInReply(c, step.userId, step.userKey);
}

// POST /auth/sign-in/totp {challenge, code, kek, remember_device}: the authenticator code, or a recovery
// code. With remember_device, and the person's setting on, the reply carries a device_token.
export async function verifySignInTotp(c: Ctx) {
  if (c.env.deps.users) return passwordsOff(c);
  if (await throttled(c, `signin-totp:${clientIp(c)}`, 120, 15 * 60)) return tooMany(c);
  const body = await readBody(c, { challenge: "string", code: "string", kek: "string", remember_device: "boolean" });
  if (!body?.challenge || !body.code || !body.kek) return fail(c, 400, "invalid_request", "challenge, code and kek required");
  const deps = c.env.deps;
  let step;
  try {
    step = await passwords.verifyTotpCode(deps, body.challenge, body.code, body.kek);
  } catch (err) {
    if (err instanceof RateLimited) return fail(c, 429, "rate_limited", err.message);
    if (err instanceof passwords.Expired) return fail(c, 401, "expired", err.message);
    if (err instanceof Forbidden) return fail(c, 401, "invalid_code", err.message);
    return passwordFailure(c, err);
  }
  const remember = body.remember_device && !step.usedRecoveryCode
    && Boolean((await deps.db.one(`SELECT remember_devices FROM users WHERE id = $1`, [step.userId]))?.remember_devices);
  const extra: Record<string, unknown> = { used_recovery_code: step.usedRecoveryCode };
  if (remember) extra.device_token = await trustDevice(deps.db, step.userId);
  return signedInReply(c, step.userId, step.userKey, extra);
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

// POST /auth/refresh {refresh_token}
export async function refresh(c: Ctx) {
  if (await throttled(c, `refresh:${clientIp(c)}`, 3000, 60 * 60)) return tooMany(c);
  const body = await readBody(c, { refresh_token: "string" });
  if (!body?.refresh_token) return fail(c, 400, "invalid_request", "refresh_token required");
  try {
    return c.json(tokensReply(await refreshSession(c.env.deps.db, body.refresh_token)));
  } catch {
    return fail(c, 401, "invalid_token", "invalid refresh token");
  }
}

// POST /auth/logout {refresh_token}
export async function logout(c: Ctx) {
  if (await throttled(c, `logout:${clientIp(c)}`, 3000, 60 * 60)) return tooMany(c);
  const body = await readBody(c, { refresh_token: "string" });
  if (!body?.refresh_token) return fail(c, 400, "invalid_request", "refresh_token required");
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
