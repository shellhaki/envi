import { cookies } from "next/headers";
import { authTokenCookie, authTokenLife, cookieFor, keepSignIn, signOutUpstream, stateCookie } from "@/lib/envi-auth";
import { safeNext } from "@/lib/safe-next";
import { upstream } from "@/lib/server-api";
import { readSession, sessionCookie } from "@/lib/web-session";

// GET /api/auth/envi/callback?code=…&state=…: where Envi Auth sends people back.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const failed = (why: string) => Response.redirect(new URL(`/auth?error=${why}`, url));
  const [code, state] = [url.searchParams.get("code"), url.searchParams.get("state")];
  const store = await cookies();
  // Another browser's state means someone is being signed in to an account they didn't choose.
  if (!code || !state || store.get(stateCookie)?.value !== state) return failed("expired");
  store.set(stateCookie, "", cookieFor(0));

  const response = await upstream("/auth/envi/finish", { method: "POST", body: JSON.stringify({ code, state }) }).catch(() => null);
  if (!response?.ok) return failed(response && response.status < 500 ? "expired" : "unavailable");
  const reply = await response.json().catch(() => ({}));
  const next = safeNext(reply.next);
  // This sign-in takes the place of the one this browser had, maybe for another account.
  const old = readSession(store.get(sessionCookie)?.value);
  if (old) await signOutUpstream(old.refresh).catch(() => null);
  store.delete(sessionCookie);
  const step = await keepSignIn(reply, next);
  if (step === null) return failed("unavailable");
  if (reply.auth_token) store.set(authTokenCookie, reply.auth_token, cookieFor(authTokenLife));
  return Response.redirect(new URL(step ? `/auth/continue?step=${step}` : next, url));
}
