import { badBody, typedBody } from "@/lib/auth-body";
import { forward } from "@/lib/auth-forward";
// Only keys derived in the browser pass through here: never the default password or the new one.
export async function POST(request: Request) {
  const body = await typedBody(request, {
    token: "string", current_kek: "string", salt: "string", kdf_memory: "number", kdf_passes: "number", kdf_parallelism: "number", auth_key: "string", kek: "string",
  });
  return body ? forward("/auth/password-setup", body) : badBody();
}
