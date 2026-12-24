import { cookies } from "next/headers";
import { upstream } from "@/lib/server-api";
import { createSession, sessionCookie, sessionOptions } from "@/lib/web-session";

// A remembered device's token (30 days, only when the person allows it in Settings), kept where page
// scripts can't read it.
export const deviceCookie = "envi_device";
export const deviceOptions = { httpOnly: true, sameSite: "strict" as const, secure: process.env.NODE_ENV === "production" && process.env.ENVI_PLAIN_HTTP !== "1", path: "/api/auth", maxAge: 30 * 24 * 60 * 60 };

// forward sends a checked body to the API and passes its reply on. Never cached: some replies carry a
// default password.
export async function forward(path: string, body: string) {
  const response = await upstream(path, { method: "POST", body });
  return new Response(await response.text(), { status: response.status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

// signInStep sends a sign-in step to the API. Tokens in the reply go into the session cookie (and a device
// token into its own cookie); the page gets everything else.
export async function signInStep(path: string, body: string) {
  const response = await upstream(path, { method: "POST", body });
  const reply = await response.json().catch(() => ({}));
  if (!response.ok) return Response.json(reply, { status: response.status });
  const { access_token, refresh_token, expires_in, device_token, ...rest } = reply;
  const signedIn = Boolean(access_token && refresh_token);
  if (!signedIn && !(rest.next === "totp" && rest.challenge)) {
    return Response.json({ code: "session_unavailable" }, { status: 502 });
  }
  const store = await cookies();
  if (access_token && refresh_token) store.set(sessionCookie, createSession(access_token, refresh_token, expires_in), sessionOptions);
  if (device_token) store.set(deviceCookie, device_token, deviceOptions);
  return Response.json({ ...rest, signed_in: signedIn }, { headers: { "Cache-Control": "no-store" } });
}
