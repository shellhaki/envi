import { badBody, typedBody } from "@/lib/auth-body";
import { signInStep } from "@/lib/auth-forward";
// The authenticator code for an existing account, or its recovery key. Tokens go into the session
// cookie (and a device token into its own cookie); the page gets everything else.
export async function POST(request: Request) {
  const body = await typedBody(request, { challenge: "string", code: "string", remember_device: "boolean" });
  if (!body) return badBody();
  return signInStep("/auth/verify-totp", body);
}
