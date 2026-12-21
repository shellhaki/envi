import { actions, attemptCookie, integrationPage } from "../session";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const { store, send } = await actions();
  const response = await send({
    action: "callback", attempt: store.get(attemptCookie)?.value,
    state: url.searchParams.get("state"), code: url.searchParams.get("code"), next: url.searchParams.get("next"),
  }).catch(() => null);
  return new Response(null, {
    status: 303,
    headers: {
      Location: integrationPage + (response?.ok ? "?vercel=confirm" : "?vercel=error"),
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}
