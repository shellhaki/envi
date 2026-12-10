import { badBody, typedBody } from "@/lib/auth-body";
import { forward } from "@/lib/auth-forward";
export async function POST(request: Request) {
  const body = await typedBody(request, { token: "string" });
  return body ? forward("/auth/password-setup/start", body) : badBody();
}
