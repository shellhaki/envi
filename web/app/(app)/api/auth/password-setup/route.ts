import { badBody, typedBody } from "@/lib/auth-body";
import { forward } from "@/lib/auth-forward";
// Opens a set-password link: the reply carries the default password, shown once on the page.
export async function POST(request: Request) {
  const body = await typedBody(request, { token: "string" });
  return body ? forward("/auth/password-setup", body) : badBody();
}
