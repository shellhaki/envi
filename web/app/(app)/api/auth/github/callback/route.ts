import { cookies } from "next/headers";
import { createSession, sessionCookie, sessionOptions } from "@/lib/web-session";
import { upstream } from "@/lib/server-api";

// GET /api/auth/github/callback?code=…&state=…: finishes GitHub sign-in. Only a
// route handler can write the session cookie, so the /auth/callback page hands
// off here instead of exchanging the code itself.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state) return Response.redirect(new URL("/auth/callback", request.url));
  const response = await upstream("/auth/github/callback", { method: "POST", body: JSON.stringify({ code, state }) }).catch(() => null);
  const reply = await response?.json().catch(() => ({})) as { access_token?: string; refresh_token?: string; expires_in?: number; next?: string };
  if (!response?.ok || !reply.access_token || !reply.refresh_token) {
    if (response?.status === 409) return Response.redirect(new URL("/auth/callback?error=password", request.url));
    return Response.redirect(new URL("/auth?error=github", request.url));
  }
  const store = await cookies();
  store.set(sessionCookie, createSession(reply.access_token, reply.refresh_token, reply.expires_in), sessionOptions);
  const next = typeof reply.next === "string" && reply.next.startsWith("/") && !reply.next.startsWith("//") ? reply.next : "/dashboard";
  return Response.redirect(new URL(next, request.url));
}
