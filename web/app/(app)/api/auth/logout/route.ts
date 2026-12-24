import { cookies } from "next/headers";
import { signOutUpstream } from "@/lib/envi-auth";
import { readSession, sessionCookie } from "@/lib/web-session";
export async function POST() {
  const store = await cookies();
  const session = readSession(store.get(sessionCookie)?.value);
  if (session) await signOutUpstream(session.refresh);
  store.delete(sessionCookie);
  return new Response(null, { status: 204 });
}
