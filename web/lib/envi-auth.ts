import { cookies } from "next/headers";
import { createSession, sessionCookie, sessionOptions } from "@/lib/web-session";
import { deviceCookie, deviceOptions } from "@/lib/auth-forward";
import { upstream } from "@/lib/server-api";

// The cookies around an Envi Auth sign-in, all out of reach of page scripts.
// stateCookie: proves the browser that comes back is the one that left.
// stepCookie: a sign-in still waiting for an authenticator code or a recovery key, and where to land.
// authTokenCookie: lets signing out here end the Envi Auth session too.
export const stateCookie = "envi_auth_state";
export const stepCookie = "envi_auth_step";
export const authTokenCookie = "envi_auth_token";
export const cookieFor = (maxAge: number) => ({ ...sessionOptions, path: "/api/auth", maxAge });

type Reply = { access_token?: string; refresh_token?: string; expires_in?: number; device_token?: string; challenge?: string; next_step?: string };

// keepSignIn stores what a finished or half-finished sign-in needs. It answers with the step still to do, "" when
// signed in, or null when the reply makes no sense.
export async function keepSignIn(reply: Reply, next: string): Promise<string | null> {
  const store = await cookies();
  if (reply.challenge && reply.next_step) {
    store.set(stepCookie, JSON.stringify({ challenge: reply.challenge, next }), cookieFor(10 * 60));
    return reply.next_step;
  }
  if (!reply.access_token || !reply.refresh_token) return null;
  store.set(sessionCookie, createSession(reply.access_token, reply.refresh_token, reply.expires_in), sessionOptions);
  if (reply.device_token) store.set(deviceCookie, reply.device_token, deviceOptions);
  store.set(stepCookie, "", cookieFor(0));
  return "";
}

// signOutUpstream ends the session at the API, and the Envi Auth one it came from.
export async function signOutUpstream(refreshToken: string): Promise<Response> {
  const store = await cookies();
  const authToken = store.get(authTokenCookie)?.value ?? "";
  store.set(authTokenCookie, "", cookieFor(0));
  return upstream("/auth/logout", { method: "POST", body: JSON.stringify({ refresh_token: refreshToken, auth_token: authToken }) });
}
