import { cookies } from "next/headers";
import { authBody, badBody } from "@/lib/auth-body";
import { upstream } from "@/lib/server-api";
import { createSession, sessionCookie, sessionOptions } from "@/lib/web-session";
export async function POST(request: Request) {
  const body = await authBody(request, ["email", "password"]);
  if (!body) return badBody();
  const response = await upstream("/auth/password", { method: "POST", body });
  const reply = await response.json().catch(() => ({}));
  if (!response.ok) return Response.json(reply, { status: response.status });
  const store = await cookies();
  store.set(sessionCookie, createSession(reply.access_token, reply.refresh_token, reply.expires_in), sessionOptions);
  return Response.json({ ok: true });
}
