// Usernames and pictures on Envi Cloud. Envi Auth keeps them, because every Envi product shows the same ones.
//
// Reads are kept for five minutes, so a change made in another product shows here soon without asking Auth for
// every page. When Auth can't be reached, people see their email instead.

import type { Deps } from "../deps";
import { authApi } from "./enviAuth";

export type Profile = { username: string | null; picture: string | null };

const KEEP_SECONDS = 5 * 60;
const RETRY_SECONDS = 30;
const NOTHING: Profile = { username: null, picture: null };
const cacheKey = (authId: string) => `envi-profile:${authId}`;

const keep = (deps: Deps, authId: string, profile: Profile, seconds = KEEP_SECONDS) =>
  deps.redis.set(cacheKey(authId), JSON.stringify(profile), seconds).catch(() => {});

export async function readProfile(deps: Deps, authId: string): Promise<Profile> {
  const kept = await deps.redis.get(cacheKey(authId)).catch(() => null);
  if (kept) return JSON.parse(kept) as Profile;
  const response = await authApi(deps, "/profile", [["sub", authId]], 2_000).catch(() => null);
  if (!response?.ok) {
    await keep(deps, authId, NOTHING, RETRY_SECONDS);
    return NOTHING;
  }
  const { username, picture } = (await response.json()) as Profile;
  await keep(deps, authId, { username, picture });
  return { username, picture };
}

export const forgetProfile = (deps: Deps, authId: string) => deps.redis.del(cacheKey(authId)).catch(() => {});

export type Refusal = { status: 400 | 404 | 409 | 413 | 429 | 503; code: string; message: string };

// changeProfile saves one thing at Auth. Auth's own refusals ("That username is taken.") are written for people,
// so they are passed on.
export async function changeProfile(deps: Deps, authId: string, what: "username" | "picture", value: string): Promise<Refusal | null> {
  const response = await authApi(deps, `/profile/${what}`, [["sub", authId], [what, value]]).catch(() => null);
  if (response?.ok) {
    await forgetProfile(deps, authId);
    return null;
  }
  const status = response?.status;
  if (status === 400 || status === 404 || status === 409 || status === 413 || status === 429) {
    const reply = (await response!.json().catch(() => ({}))) as { error?: string; error_description?: string };
    return { status, code: reply.error ?? "invalid_request", message: reply.error_description ?? "That didn't work. Try again." };
  }
  return { status: 503, code: "auth_unavailable", message: "Your profile can't be changed right now. Try again soon." };
}
