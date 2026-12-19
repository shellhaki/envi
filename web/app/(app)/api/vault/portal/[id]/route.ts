import { cookies } from "next/headers";
import { upstream } from "@/lib/server-api";

type Context = { params: Promise<{ id: string }> };
const name = "envi_vault_portal";
const idPattern = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const tokenPattern = /^[\da-f]{64}$/;
const noStore = { "Cache-Control": "no-store" };

function error(status: number, message: string) {
  return Response.json({ error: message }, { status, headers: noStore });
}

function cookieOptions(id: string) {
  return {
    httpOnly: true, sameSite: "strict" as const, secure: process.env.NODE_ENV === "production",
    path: `/api/vault/portal/${id}`,
  };
}

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host === request.headers.get("host") &&
      (process.env.NODE_ENV !== "production" || new URL(origin).protocol === "https:");
  } catch {
    return false;
  }
}

async function relay(response: Response) {
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    return error(response.status, typeof body.error === "string" ? body.error : "The handoff is unavailable.");
  }
  return new Response(response.body, { status: response.status, headers: { ...noStore, "Content-Type": "application/json" } });
}

export async function GET(_request: Request, { params }: Context) {
  const { id } = await params;
  if (!idPattern.test(id)) return error(404, "Handoff not found.");
  const store = await cookies();
  const token = store.get(name)?.value ?? "";
  if (!tokenPattern.test(token)) return error(401, "Verify your invited email to open this handoff.");
  try {
    const response = await upstream(`/vault/portals/${id}`, { headers: { Authorization: `Bearer ${token}` } });
    if (response.status === 401) store.set(name, "", { ...cookieOptions(id), maxAge: 0 });
    return relay(response);
  } catch {
    return error(502, "Could not load the handoff. Try again.");
  }
}

export async function POST(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return error(403, "Invalid request origin.");
  const { id } = await params;
  if (!idPattern.test(id)) return error(404, "Handoff not found.");
  const body = await request.json().catch(() => null);
  if (body && (body.action === "login-code" || body.action === "login-confirm")) {
    return loginAction(id, body);
  }
  if (!body || !["request", "verify"].includes(body.action)) return error(400, "Invalid verification request.");
  const requestCode = body.action === "request";
  if (requestCode ? typeof body.email !== "string" || body.email.length > 254
    : typeof body.challenge !== "string" || !tokenPattern.test(body.challenge) ||
      typeof body.code !== "string" || !/^\d{6}$/.test(body.code)) {
    return error(400, "Check your email address or verification code.");
  }
  try {
    const response = await upstream(`/vault/portals/${id}/${requestCode ? "code" : "verify"}`, {
      method: "POST",
      body: JSON.stringify(requestCode ? { email: body.email } : { challenge: body.challenge, code: body.code }),
    });
    if (requestCode || !response.ok) return relay(response);

    const session = await response.json();
    if (typeof session.token !== "string" || !tokenPattern.test(session.token) || session.max_age !== 604800) {
      return error(502, "Could not open the handoff. Try again.");
    }
    (await cookies()).set(name, session.token, { ...cookieOptions(id), maxAge: session.max_age });
    return Response.json({ verified: true }, { headers: noStore });
  } catch {
    return error(502, "Could not verify your email. Try again.");
  }
}

async function loginAction(id: string, body: Record<string, unknown>) {
  const login = body.login, purpose = body.purpose;
  const requesting = body.action === "login-code";
  if (typeof login !== "string" || !idPattern.test(login) || (purpose !== "reveal" && purpose !== "copy") ||
      (!requesting && (typeof body.challenge !== "string" || !tokenPattern.test(body.challenge) ||
        typeof body.code !== "string" || !/^\d{6}$/.test(body.code)))) {
    return error(400, "Check the sample login action and code.");
  }
  const token = (await cookies()).get(name)?.value ?? "";
  if (!tokenPattern.test(token)) return error(401, "Verify your invited email first.");
  try {
    const response = await upstream(`/vault/portals/${id}/logins/${login}/${requesting ? "code" : "confirm"}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(requesting ? { purpose } : { purpose, challenge: body.challenge, code: body.code }),
    });
    return relay(response);
  } catch {
    return error(502, "Could not verify your access. Try again.");
  }
}

export async function DELETE(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return error(403, "Invalid request origin.");
  const { id } = await params;
  if (!idPattern.test(id)) return error(404, "Handoff not found.");
  const store = await cookies();
  const token = store.get(name)?.value ?? "";
  if (tokenPattern.test(token)) {
    try {
      const response = await upstream(`/vault/portals/${id}/session`, {
        method: "DELETE", headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) return error(502, "Could not sign out. Try again.");
    } catch {
      return error(502, "Could not sign out. Try again.");
    }
  }
  store.set(name, "", { ...cookieOptions(id), maxAge: 0 });
  return new Response(null, { status: 204, headers: noStore });
}
