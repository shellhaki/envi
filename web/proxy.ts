import { NextResponse, type NextRequest } from "next/server";
import { accessExpired, readSession, sessionCookie } from "@/lib/web-session";
import { CLOUD_URL, DOCS_URL } from "@/lib/site";
import { vaultOrigin } from "@/lib/vault-origin";

const SITE_HOSTS = ["envisecrets.com", "www.envisecrets.com"];
const CLOUD_PATHS = ["/dashboard", "/auth", "/invite", "/device", "/billing", "/settings", "/admin", "/api", "/set-password", "/recover", "/secure-account"];

const OLD_DOCS = ["agents", "ci-service-tokens", "cli", "cloudflare-workers", "concepts", "docker", "installation", "invitations", "quickstart", "self-hosting", "vercel", "web-dashboard"];

// Server Components cannot write cookies, so a page render can never rotate an
// expired session itself — it would just bounce the visitor to /auth while a
// valid refresh token sat unused in the cookie. Proxy catches document requests
// beforehand and sends them through the refresh Route Handler, which can write.
//
// This stays deliberately network-free: Proxy runs on every route, including
// prefetches, and refresh tokens are single-use. The access expiry is read
// straight from the signed cookie, so only a genuinely due session redirects.
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const host = request.headers.get("host") ?? "";

  const bareHost = host.split(":")[0];
  if ((bareHost === new URL(vaultOrigin).hostname || bareHost === "vault.localhost") &&
      (pathname === "/" || pathname === "/app")) {
    const url = request.nextUrl.clone();
    url.pathname = "/vault/app";
    return NextResponse.rewrite(url);
  }

  // The Vault client portal has its own session and works independently of Envi sign-in.
  if (pathname.startsWith("/portal/")) return NextResponse.next();

  // The docs are app/docs, served at the root of their own host: docs.envisecrets.com/secrets/cli
  // is app/docs/secrets/cli. Locally that host is docs.localhost:3000.
  if (host.startsWith("docs.")) {
    const url = request.nextUrl.clone();
    // Every page was a Secrets page before the docs covered more products, so /cli is now /secrets/cli.
    if (OLD_DOCS.includes(pathname.split("/")[1])) {
      const moved = new URL(`${request.nextUrl.protocol}//${host}`);
      moved.pathname = `/secrets${pathname}`;
      moved.search = search;
      return NextResponse.redirect(moved, 308);
    }
    url.pathname = pathname === "/" ? "/docs" : `/docs${pathname}`;
    return NextResponse.rewrite(url);
  }
  if (pathname === "/docs" || pathname.startsWith("/docs/")) {
    // On envisecrets.com and Envi Cloud the docs are docs.envisecrets.com; elsewhere, docs. in front of the host.
    // A numeric loopback address cannot have a docs subdomain.
    if (bareHost === "127.0.0.1") return NextResponse.next();
    const url = new URL(bareHost.endsWith("envisecrets.com") ? DOCS_URL : `${request.nextUrl.protocol}//docs.${host}`);
    url.pathname = pathname.slice("/docs".length) || "/";
    url.search = search;
    return NextResponse.redirect(url);
  }

  // envisecrets.com is the public site; the hosted Secrets dashboard is Envi Cloud. Old links to the
  // dashboard on the main site, such as invitations in past emails, move there with their path.
  if (SITE_HOSTS.includes(bareHost) && CLOUD_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return NextResponse.redirect(new URL(pathname + search, CLOUD_URL), 308);
  }
  // The main site has no sign-in, so an old session cookie there is never refreshed.
  if (SITE_HOSTS.includes(bareHost)) return NextResponse.next();
  if (bareHost === new URL(CLOUD_URL).hostname && pathname === "/") {
    return NextResponse.redirect(new URL("/dashboard", CLOUD_URL));
  }

  // Route Handlers answer fetch() calls, which must not be answered with a
  // redirect; /api/envi refreshes inline instead.
  if (pathname.startsWith("/api/")) return NextResponse.next();

  const session = readSession(request.cookies.get(sessionCookie)?.value);
  if (!session || !accessExpired(session)) return NextResponse.next();

  const url = request.nextUrl.clone();
  url.pathname = "/api/auth/refresh";
  url.search = "";
  url.searchParams.set("next", pathname + search);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|gif|svg|ico|webp|woff2?)$).*)"],
};
