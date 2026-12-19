import { parseSafeNext } from "@/lib/safe-next";
import { upstream } from "@/lib/server-api";

// GET /api/auth/github/start?next=…: asks the API for a one-time GitHub page and sends the browser there.
// When the API refuses, the browser lands back on sign-in with an error flag.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const next = parseSafeNext(url.searchParams.get("next")) ?? "";
  const response = await upstream("/auth/github/start", { method: "POST", body: JSON.stringify({ next }) }).catch(() => null);
  const reply = await response?.json().catch(() => ({})) as { url?: string };
  if (!response?.ok || typeof reply.url !== "string") {
    return Response.redirect(new URL("/auth?error=github", request.url));
  }
  return Response.redirect(reply.url);
}
