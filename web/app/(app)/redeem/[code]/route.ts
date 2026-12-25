import { cookies } from "next/headers";
import { couponCookie, isCode } from "@/lib/coupon";
import { readSession, sessionCookie } from "@/lib/web-session";

// GET /redeem/ENVI-…: the link in a coupon email. It opens Billing with the code filled in, after signing in if needed.
export async function GET(_: Request, { params }: { params: Promise<{ code: string }> }) {
  const code = (await params).code.toUpperCase();
  const jar = await cookies();
  if (isCode(code)) {
    jar.set(couponCookie, code, { path: "/", maxAge: 7 * 24 * 60 * 60, sameSite: "lax", secure: process.env.NODE_ENV === "production" });
  }
  const signedIn = readSession(jar.get(sessionCookie)?.value);
  return new Response(null, { status: 307, headers: { Location: signedIn ? "/dashboard/billing" : "/auth?next=/dashboard/billing" } });
}
