import { cookies } from "next/headers";
import { readSession, sessionCookie, sessionOptions } from "@/lib/web-session";
import { upstream } from "@/lib/server-api";

export const attemptCookie = "envi_vercel_attempt";
export const attemptCookieOptions = { ...sessionOptions, path: "/vercel", maxAge: 900 };
export const integrationPage = "/dashboard/integrations";

export async function actions() {
  const store = await cookies();
  const session = readSession(store.get(sessionCookie)?.value);
  return {
    store,
    send(body: Record<string, unknown>) {
      if (!session) return Promise.resolve(Response.json({}, { status: 401 }));
      return upstream("/integrations/vercel", {
        method: "POST", body: JSON.stringify(body), headers: { Authorization: `Bearer ${session.access}` },
      });
    },
  };
}

export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  return !!origin && URL.canParse(origin) && new URL(origin).host === host;
}
