import { cookies } from "next/headers";
import { badBody, typedBody } from "@/lib/auth-body";
import { keepSignIn, stepCookie } from "@/lib/envi-auth";
import { safeNext } from "@/lib/safe-next";
import { upstream } from "@/lib/server-api";

// POST /api/auth/envi/step: the authenticator code or recovery key a sign-in still needs. The challenge stays in
// its cookie; the page only learns what comes next.
export async function POST(request: Request) {
  const body = await typedBody(request, { code: "string", start_over: "boolean", remember_device: "boolean" });
  if (!body) return badBody();
  let waiting: { challenge?: string; next?: string } = {};
  try {
    waiting = JSON.parse((await cookies()).get(stepCookie)?.value ?? "{}");
  } catch {
    // Treated as expired below.
  }
  if (!waiting.challenge) return Response.json({ code: "expired" }, { status: 401 });
  const response = await upstream("/auth/envi/step", { method: "POST", body: JSON.stringify({ ...JSON.parse(body), challenge: waiting.challenge }) }).catch(() => null);
  if (!response) return Response.json({ code: "unavailable" }, { status: 502 });
  const reply = await response.json().catch(() => ({}));
  if (!response.ok) return Response.json({ code: reply.code }, { status: response.status });
  const next = safeNext(waiting.next);
  const step = await keepSignIn(reply, next);
  if (step === null) return Response.json({ code: "unavailable" }, { status: 502 });
  return Response.json({ to: step ? `/auth/continue?step=${step}` : next }, { headers: { "Cache-Control": "no-store" } });
}
