"use client";

// Talking to the Envi API from the browser. Requests go to this app's own
// /api/envi proxy, which holds the session cookie and adds the bearer token;
// the browser never sees a token.

// One rotation per expiry, no matter how many requests notice at once. A page
// fires several fetches in parallel, so without this they each redeem the same
// single-use refresh token and all but one come back "authentication required"
// — a session that looks broken until you reload.
let rotating: Promise<boolean> | null = null;

function ensureSession() {
  rotating ??= fetch("/api/auth/refresh", { method: "POST" })
    .then((response) => response.ok)
    .catch(() => false)
    .finally(() => { rotating = null; });
  return rotating;
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const send = () => fetch("/api/envi" + path, { ...init, headers: { "Content-Type": "application/json", ...init.headers } });
  let response = await send();
  if (response.status === 401 && await ensureSession()) response = await send();
  const reply = await response.json().catch(() => ({}));
  // Status travels with the error so callers can branch on it rather than
  // matching on message text.
  if (!response.ok) throw Object.assign(new Error(reply.error || "Request failed"), { status: response.status });
  return reply as T;
}
