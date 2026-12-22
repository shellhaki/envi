import { cookies } from "next/headers";
import { oauthStateCookie, oauthStateMatches, oauthStateOptions } from "@/lib/github-oauth-state";
import { createSession, sessionCookie, sessionOptions } from "@/lib/web-session";
import { safeNext } from "@/lib/safe-next";
import { upstream } from "@/lib/server-api";

// GET /api/auth/github/callback?code=…&state=…: finishes GitHub sign-in. Only a
// route handler can write the session cookie, so the /auth/callback page hands
// off here instead of exchanging the code itself.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state) return Response.redirect(new URL("/auth/callback", request.url));
  // Only the browser that started this sign-in may finish it (login CSRF).
  const store = await cookies();
  const bound = oauthStateMatches(store.get(oauthStateCookie)?.value, state);
  store.set(oauthStateCookie, "", { ...oauthStateOptions, maxAge: 0 });
  if (!bound) return Response.redirect(new URL("/auth?error=github", request.url));
  const response = await upstream("/auth/github/callback", { method: "POST", body: JSON.stringify({ code, state }) }).catch(() => null);
  const reply = await response?.json().catch(() => ({})) as { access_token?: string; refresh_token?: string; expires_in?: number; next?: string };
  if (!response?.ok || !reply.access_token || !reply.refresh_token) {
    if (response?.status === 409) return Response.redirect(new URL("/auth/callback?error=password", request.url));
    return Response.redirect(new URL("/auth?error=github", request.url));
  }
  store.set(sessionCookie, createSession(reply.access_token, reply.refresh_token, reply.expires_in), sessionOptions);
  const next = safeNext(reply.next);
  return Response.redirect(new URL(next, request.url));
}
