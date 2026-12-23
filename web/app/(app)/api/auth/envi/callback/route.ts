import { cookies } from "next/headers";
import { deviceCookie } from "@/lib/auth-forward";
import { authTokenCookie, cookieFor, keepSignIn, stateCookie } from "@/lib/envi-auth";
import { safeNext } from "@/lib/safe-next";
import { upstream } from "@/lib/server-api";

// GET /api/auth/envi/callback?code=…&state=…: where Envi Auth sends people back.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const failed = (why: string) => Response.redirect(new URL(`/auth?error=${why}`, url));
  const [code, state] = [url.searchParams.get("code"), url.searchParams.get("state")];
  const store = await cookies();
  // Another browser's state means someone is being signed in to an account they didn't choose.
  if (!code || !state || store.get(stateCookie)?.value !== state) return failed("expired");
  store.set(stateCookie, "", cookieFor(0));

  const device = store.get(deviceCookie)?.value ?? "";
  const response = await upstream("/auth/envi/finish", { method: "POST", body: JSON.stringify({ code, state, device_token: device }) }).catch(() => null);
  if (!response?.ok) return failed(response && response.status < 500 ? "expired" : "unavailable");
  const reply = await response.json().catch(() => ({}));
  const next = safeNext(reply.next);
  const step = await keepSignIn(reply, next);
  if (step === null) return failed("unavailable");
  if (reply.auth_token) store.set(authTokenCookie, reply.auth_token, cookieFor(7 * 24 * 60 * 60));
  return Response.redirect(new URL(step ? `/auth/continue?step=${step}` : next, url));
}
