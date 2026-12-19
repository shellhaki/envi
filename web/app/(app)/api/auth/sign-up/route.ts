import { badBody, typedBody } from "@/lib/auth-body";
import { forward } from "@/lib/auth-forward";
// The browser sends the keys derived from the new password, never the password itself.
export async function POST(request: Request) {
  const body = await typedBody(request, {
    email: "string", salt: "string", kdf_memory: "number", kdf_passes: "number", kdf_parallelism: "number",
    auth_key: "string", kek: "string",
  });
  if (!body) return badBody();
  return forward("/auth/sign-up", body);
}
