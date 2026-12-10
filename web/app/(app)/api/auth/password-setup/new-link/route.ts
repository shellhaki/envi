import { badBody, typedBody } from "@/lib/auth-body";
import { forward } from "@/lib/auth-forward";
export async function POST(request: Request) {
  const body = await typedBody(request, { email: "string" });
  return body ? forward("/auth/password-setup/new-link", body) : badBody();
}
