import { cookies } from "next/headers";
import { badBody, typedBody } from "@/lib/auth-body";
import { deviceCookie, signInStep } from "@/lib/auth-forward";
// The emailed code, with the KEK the browser derived; the remembered-device cookie rides along.
export async function POST(request: Request) {
  const body = await typedBody(request, { challenge: "string", code: "string", kek: "string" });
  if (!body) return badBody();
  const device = (await cookies()).get(deviceCookie)?.value ?? "";
  return signInStep("/auth/sign-in/verify", JSON.stringify({ ...JSON.parse(body), device_token: device }));
}
