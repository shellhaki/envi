// Email login codes, sent and checked through Redis with a rate limit.

import { equalHex, randomBelow, sha256Hex } from "../crypto";
import type { Deps } from "../deps";
import type { Message } from "../mail";
import { layout } from "../emails/layout";
import { RateLimited } from "../errors";
import { findOrCreateAccount } from "./workspace";

const CODE_SECONDS = 10 * 60;
const MAX_GUESSES = 10;
const CODES_PER_HOUR = 20;

// sendLoginCode emails a fresh 6-digit code and stores only its hash.
export async function sendLoginCode(deps: Deps, rawEmail: string): Promise<void> {
  const email = normalise(rawEmail);
  const requests = await deps.redis.incr(`otp:req:${email}`, 60 * 60);
  if (requests > CODES_PER_HOUR) throw new RateLimited("too many OTP requests");

  const code = String(randomBelow(1_000_000)).padStart(6, "0");
  await deps.redis.set(`otp:${email}`, await sha256Hex(code), CODE_SECONDS);
  await deps.mailer.send(codeEmail(rawEmail.trim(), code));
}

// hasAccount says whether an address already belongs to someone. Sign-in starts here for existing
// accounts; new addresses go through sign-up first, so verify-otp never creates one.
export async function hasAccount(deps: Deps, rawEmail: string): Promise<boolean> {
  const row = await deps.db.one(`SELECT 1 FROM users WHERE lower(email) = $1`, [normalise(rawEmail)]);
  return Boolean(row);
}

// checkLoginCode verifies the code and returns the user ID, creating the bare account when it has none
// yet (sign-up reaches this only after proving the inbox, so committing its password and keys in
// verifySignupCode is the write that the proof allows). A wrong guess leaves the code usable; a
// right one uses it up.
export async function checkLoginCode(deps: Deps, rawEmail: string, code: string): Promise<string> {
  const email = normalise(rawEmail);
  const guesses = await deps.redis.incr(`otp:try:${email}`, CODE_SECONDS);
  if (guesses > MAX_GUESSES) throw new RateLimited("too many attempts");

  const stored = await deps.redis.get(`otp:${email}`);
  if (!stored || !equalHex(stored, await sha256Hex(code.trim()))) throw new Error("invalid or expired OTP");
  // Single-use even under concurrency: a get-compare-delete lets two in-flight requests both
  // read the code before either deletes it. claimOnce makes only the first correct presenter
  // proceed; the rest are refused as if the code were gone.
  if (!(await claimOnce(deps.redis, `otp:take:${email}:${stored}`, CODE_SECONDS))) throw new Error("invalid or expired OTP");
  await deps.redis.del(`otp:${email}`);
  await deps.redis.del(`otp:try:${email}`);
  return findOrCreateAccount(deps, email);
}

// claimOnce atomically spends one allowance for a key: true only for the first caller. It rides
// on Redis's INCR (atomic in Upstash, Bun's Redis and the in-memory implementation alike), so
// no Lua or extra Redis surface is needed to make a read-compare-delete single-use.
export async function claimOnce(redis: Deps["redis"], key: string, ttlSeconds: number): Promise<boolean> {
  return (await redis.incr(key, ttlSeconds)) === 1;
}

function normalise(email: string) {
  return email.trim().toLowerCase();
}

function codeEmail(to: string, code: string): Message {
  return {
    to,
    subject: "Envi login code",
    text: `Your Envi code is ${code}. It works once and expires in 10 minutes.\n\nDidn't try to sign in? Ignore this email: nobody gets in without the code.`,
    html: layout({
      preheader: `${code} is your Envi code. It expires in 10 minutes.`,
      title: "Your sign-in code",
      highlight: "code",
      body: ["Enter this code to finish signing in. It works once and expires in 10 minutes."],
      code,
      after: ["Didn&rsquo;t try to sign in? Ignore this email. Nobody gets in without this code."],
      footer: "You asked to sign in to Envi with this email address.",
    }),
  };
}
