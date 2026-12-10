import { badBody, typedBody } from "@/lib/auth-body";
import { signInStep } from "@/lib/auth-forward";
export async function POST(request: Request) {
  const body = await typedBody(request, { challenge: "string", code: "string", kek: "string", remember_device: "boolean" });
  if (!body) return badBody();
  return signInStep("/auth/sign-in/totp", body);
}
