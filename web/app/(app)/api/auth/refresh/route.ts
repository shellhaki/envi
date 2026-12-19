import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { safeNext } from "@/lib/safe-next";
import { upstream } from "@/lib/server-api";
import { accessExpired, createSession, readSession, sessionCookie, sessionOptions } from "@/lib/web-session";

// Only same-origin absolute paths, so ?next= cannot be used as an open redirect.
function destination(value: string | null) {
  return safeNext(value);
}

// The single place the session is refreshed. Proxy sends document requests here
// when the access token is due, so a rotation happens once per expiry rather
// than once per in-flight request — refresh tokens are single-use, and parallel
// redemptions would revoke the session.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const next = destination(url.searchParams.get("next"));
  const store = await cookies();
  const session = readSession(store.get(sessionCookie)?.value);
  // Success redirects strip the retry marker so it never persists in the
  // address bar and later short-circuits a fresh failure into a deletion.
  const cleanNext = () => {
    const target = new URL(next, url);
    target.searchParams.delete("refresh_retry");
    return target;
  };
  if (!session) return NextResponse.redirect(new URL("/auth", url), { status: 303 });
  // Another request may have rotated the cookie while this one was queued.
  if (!accessExpired(session)) return NextResponse.redirect(cleanNext(), { status: 303 });

  // A failed rotation is not proof the session is dead (mirrors POST below,
  // which preserves the cookie on failure): a transient deploy 5xx/429, or
  // losing the single-use-token race to a rotation whose cookie this request
  // never saw, must not sign the user out while the winning session is
  // alive. So bounce back to next once with a marker, cookie kept; Proxy
  // sends a still-due document through here again with the marker in next,
  // and only that second failure deletes the cookie and goes to /auth —
  // a genuinely dead token cannot redirect-loop through Proxy forever.
  const retried = new URL(next, url).searchParams.get("refresh_retry") === "1";
  const fail = () => {
    if (retried) {
      const dead = NextResponse.redirect(new URL("/auth", url), { status: 303 });
      dead.cookies.delete(sessionCookie);
      return dead;
    }
    const retry = new URL(next, url);
    retry.searchParams.set("refresh_retry", "1");
    return NextResponse.redirect(retry, { status: 303 });
  };

  const rotated = await upstream("/auth/refresh", { method: "POST", body: JSON.stringify({ refresh_token: session.refresh }) }).catch(() => null);
  if (!rotated?.ok) return fail();
  const tokens = await rotated.json().catch(() => ({}));
  if (!tokens.access_token || !tokens.refresh_token) return fail();
  const response = NextResponse.redirect(cleanNext(), { status: 303 });
  response.cookies.set(sessionCookie, createSession(tokens.access_token, tokens.refresh_token, tokens.expires_in), sessionOptions);
  return response;
}

// The same rotation, for fetch() callers, which cannot follow a 303 to an HTML
// page. The browser calls this once on a 401 and retries — the point being that
// a page's parallel fetches coordinate in the browser, where there is exactly
// one of them, rather than racing to redeem one single-use refresh token from
// however many server instances happen to be handling them.
export async function POST() {
  const store = await cookies();
  const session = readSession(store.get(sessionCookie)?.value);
  if (!session) return new NextResponse(null, { status: 401 });
  // Already rotated by whoever got here first: report success without
  // redeeming again, so the caller just retries against the fresh cookie.
  if (!accessExpired(session)) return new NextResponse(null, { status: 204 });

  const rotated = await upstream("/auth/refresh", { method: "POST", body: JSON.stringify({ refresh_token: session.refresh }) }).catch(() => null);
  if (!rotated?.ok) return new NextResponse(null, { status: 401 });
  const tokens = await rotated.json().catch(() => ({}));
  if (!tokens.access_token || !tokens.refresh_token) return new NextResponse(null, { status: 401 });
  const response = new NextResponse(null, { status: 204 });
  response.cookies.set(sessionCookie, createSession(tokens.access_token, tokens.refresh_token, tokens.expires_in), sessionOptions);
  return response;
}
