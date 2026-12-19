import { cookies } from "next/headers";
import { authBody, badBody } from "@/lib/auth-body";
import { deviceCookie, signInStep } from "@/lib/auth-forward";
// The emailed code for an existing account; the remembered-device cookie rides along so a trusted
// browser can skip the authenticator. With two-step sign-in on, the reply carries the challenge for
// the authenticator step instead of a session.
export async function POST(request: Request) {
  const body = await authBody(request, ["email", "code"]);
  if (!body) return badBody();
  const device = (await cookies()).get(deviceCookie)?.value ?? "";
  return signInStep("/auth/verify-otp", JSON.stringify({ ...JSON.parse(body), device_token: device }));
}
