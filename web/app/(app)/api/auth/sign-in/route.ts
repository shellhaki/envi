import { authBody, badBody } from "@/lib/auth-body";
import { upstream } from "@/lib/server-api";
// The browser sends the auth key derived from the password, never the password itself.
export async function POST(request: Request) {
  const body = await authBody(request, ["email", "auth_key"]);
  if (!body) return badBody();
  const response = await upstream("/auth/sign-in", { method: "POST", body });
  return new Response(await response.text(), { status: response.status, headers: { "Content-Type": "application/json" } });
}
