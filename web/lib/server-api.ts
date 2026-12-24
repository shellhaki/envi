import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { readSession, sessionCookie } from "@/lib/web-session";

// `??` would accept an empty ENVI_API_URL and leave base "", making every
// upstream call a relative URL that fetch rejects. The Go side already treats
// empty as unset; match it.
const base = process.env.ENVI_API_URL || "http://127.0.0.1:8080";
export async function upstream(path: string, init: RequestInit = {}) { return fetch(base + path, { ...init, cache: "no-store", headers: { "Content-Type": "application/json", ...init.headers } }); }
export const accountStatus = cache(async () => {
  const session = readSession((await cookies()).get(sessionCookie)?.value);
  if (!session) return null;
  const response = await upstream("/me", { headers: { Authorization: `Bearer ${session.access}` } }).catch(() => null);
  if (response?.status === 401) return null;
  if (!response?.ok) return "unavailable" as const;
  return response.json() as Promise<{ ID: string; Email: string; OrganizationID: string; Onboarded: boolean; PasswordSet: boolean; DefaultPassword: boolean; TwoFactor: boolean; RememberDevices: boolean; EmailNotifications?: boolean; PushNotifications?: boolean; KeyInSession: boolean; HasRecoveryKey?: boolean; Username?: string | null; Picture?: string | null; Role: "" | "admin" | "contributor" }>;
});

export async function account() {
  const result = await accountStatus();
  return result === "unavailable" ? null : result;
}

export type Instance = { mode: string; sign_in: "email" | "password"; passwords?: boolean; billing: boolean; oauth?: string[]; auth?: string };

// auth is the address of Envi Auth, when it signs people in.
// instance says how the API signs people in. A self-hosted instance signs in with a password and has no billing.
// cache() memoizes for one server request only (discarded afterwards, never shared
// across requests or users): layouts and their pages both call instance(), so without
// it every render pays two identical /instance round trips. This is public instance
// config, not session/account data, so per-request memoization is safe here.
export const instance = cache(async (): Promise<Instance> => {
  const response = await upstream("/instance", { signal: AbortSignal.timeout(3000) }).catch(() => null);
  if (!response?.ok) return { mode: "hosted", sign_in: "email", billing: true };
  return response.json();
});
// displayName is the username from Envi Auth, or the start of the email without one (self-hosted, or Auth is down).
export function displayName(user: { Email: string; Username?: string | null }) { return user.Username || user.Email.split("@", 1)[0]; }
