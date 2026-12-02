import { authBody, badBody } from "@/lib/auth-body";
import { upstream } from "@/lib/server-api";
export async function POST(request: Request) {
  const body = await authBody(request, ["email"]);
  if (!body) return badBody();
  const response = await upstream("/auth/request-otp", { method: "POST", body });
  return new Response(await response.text(), { status: response.status, headers: { "Content-Type": "application/json" } });
}
