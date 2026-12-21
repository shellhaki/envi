import { actions, attemptCookie, attemptCookieOptions, integrationPage, sameOrigin } from "../session";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response("Invalid request origin", { status: 403 });
  const form = await request.formData();
  const { store, send } = await actions();
  const response = await send({ action: "start", org: form.get("org"), team: form.get("team") });
  if (!response.ok) return Response.redirect(new URL(integrationPage + "?vercel=error", request.url), 303);
  const { url, attempt } = await response.json();
  if (typeof url !== "string" || !URL.canParse(url) || new URL(url).origin !== "https://vercel.com" ||
      typeof attempt !== "string") return new Response("Invalid Vercel setup response", { status: 502 });
  store.set(attemptCookie, attempt, attemptCookieOptions);
  return Response.redirect(url, 303);
}
