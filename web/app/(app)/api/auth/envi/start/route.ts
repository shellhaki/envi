import { cookies } from "next/headers";
import { cookieFor, stateCookie } from "@/lib/envi-auth";
import { parseSafeNext } from "@/lib/safe-next";
import { upstream } from "@/lib/server-api";

// GET /api/auth/envi/start?next=…: sends the browser to Envi Auth to sign in.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const next = parseSafeNext(url.searchParams.get("next")) ?? "";
  const response = await upstream("/auth/envi/start", { method: "POST", body: JSON.stringify({ next, origin: url.origin }) }).catch(() => null);
  const reply = (await response?.json().catch(() => ({}))) as { url?: string; state?: string } | undefined;
  if (!response?.ok || !reply?.url || !reply.state) return Response.redirect(new URL("/auth?error=unavailable", url));
  (await cookies()).set(stateCookie, reply.state, cookieFor(60 * 60));
  return Response.redirect(reply.url);
}
