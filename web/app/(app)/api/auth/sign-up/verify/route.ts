import { badBody, typedBody } from "@/lib/auth-body";
import { forward } from "@/lib/auth-forward";
// The emailed code, with the KEK the browser derived; the reply carries the authenticator setup.
export async function POST(request: Request) {
  const body = await typedBody(request, { challenge: "string", code: "string", kek: "string" });
  if (!body) return badBody();
  return forward("/auth/sign-up/verify", body);
}
