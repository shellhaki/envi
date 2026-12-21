import { actions, attemptCookie, attemptCookieOptions, sameOrigin } from "../session";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response("Invalid request origin", { status: 403 });
  const { store, send } = await actions();
  const attempt = store.get(attemptCookie)?.value;
  store.set(attemptCookie, "", { ...attemptCookieOptions, maxAge: 0 });
  const response = await send({ action: "connect", attempt });
  return new Response(response.body, {
    status: response.status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
