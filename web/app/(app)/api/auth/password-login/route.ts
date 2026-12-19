import { badBody, typedBody } from "@/lib/auth-body";
import { signInStep } from "@/lib/auth-forward";
// Password bridge for accounts made before passwordless sign-in: the password-derived KEK opens
// the account key server-side (which backfills the authenticator copy), then the usual challenge
// — or a session, when two-step is off — comes back; signInStep banks any tokens in the cookie.
export async function POST(request: Request) {
  const body = await typedBody(request, { email: "string", kek: "string" });
  if (!body) return badBody();
  return signInStep("/auth/password-login", body);
}
