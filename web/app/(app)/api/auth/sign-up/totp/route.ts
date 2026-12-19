import { badBody, typedBody } from "@/lib/auth-body";
import { signInStep } from "@/lib/auth-forward";
// A code from the new authenticator, with the KEK the browser derived. Tokens go into the session cookie.
export async function POST(request: Request) {
  const body = await typedBody(request, { challenge: "string", code: "string", kek: "string" });
  if (!body) return badBody();
  return signInStep("/auth/sign-up/totp", body);
}
