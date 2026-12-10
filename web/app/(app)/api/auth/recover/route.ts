import { badBody, typedBody } from "@/lib/auth-body";
import { forward } from "@/lib/auth-forward";
export async function POST(request: Request) {
  const body = await typedBody(request, {
    email: "string", code: "string", recovery_key: "string", two_factor_code: "string",
    salt: "string", kdf_memory: "number", kdf_passes: "number", kdf_parallelism: "number", auth_key: "string", kek: "string",
  });
  return body ? forward("/auth/recover", body) : badBody();
}
