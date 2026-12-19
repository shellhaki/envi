import { beforeEach, describe, expect, test } from "bun:test";

const bunTest = (await import("bun:test")) as unknown as {
  mock: { module: (spec: string, factory: () => unknown) => void };
};
const mock = bunTest.mock;

let upstreamImpl: (path: string, init?: RequestInit) => Promise<Response> = async () => new Response("boom", { status: 500 });
const cookieJar = new Map<string, string>();

mock.module("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (cookieJar.has(name) ? { value: cookieJar.get(name)! } : undefined),
    set: (name: string, value: string) => { cookieJar.set(name, value); },
    delete: (name: string) => { cookieJar.delete(name); },
  }),
}));
mock.module("@/lib/server-api", () => ({
  upstream: (path: string, init?: RequestInit) => upstreamImpl(path, init),
}));

const { GET } = await import("./route");
const { createSession, sessionCookie } = await import("@/lib/web-session");

function seedExpired() {
  cookieJar.clear();
  cookieJar.set(sessionCookie, createSession("acc-old", "ref-old", 1));
}
function req(next: string) {
  return new Request("http://localhost/api/auth/refresh?next=" + encodeURIComponent(next));
}
function setCookies(res: Response) {
  const anyHeaders = res.headers as Headers & { getSetCookie?: () => string[] };
  return anyHeaders.getSetCookie ? anyHeaders.getSetCookie().join("; ") : (res.headers.get("set-cookie") ?? "");
}

beforeEach(() => { seedExpired(); });

describe("GET /api/auth/refresh", () => {
  test("first upstream failure keeps the cookie and bounces back with the retry marker", async () => {
    upstreamImpl = async () => new Response("boom", { status: 500 });
    const res = await GET(req("/dashboard"));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toContain("refresh_retry=1");
    expect(setCookies(res)).not.toContain(sessionCookie + "=;");
    expect(cookieJar.get(sessionCookie) !== undefined).toBe(true);
  });

  test("second failure (marker present) deletes the cookie and goes to /auth", async () => {
    upstreamImpl = async () => new Response("no", { status: 401 });
    const res = await GET(req("/dashboard?refresh_retry=1"));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toContain("/auth");
    const sc = setCookies(res);
    expect(sc).toContain(sessionCookie + "=");
    expect(sc.includes("Max-Age=0") || sc.includes("1970")).toBe(true);
  });

  test("successful rotation strips the retry marker and sets the new cookie", async () => {
    upstreamImpl = async () => new Response(JSON.stringify({ access_token: "acc-new", refresh_token: "ref-new", expires_in: 900 }), { status: 200 });
    const res = await GET(req("/dashboard?refresh_retry=1&tab=1"));
    expect(res.status).toBe(303);
    const loc = res.headers.get("location") ?? "";
    expect(loc).not.toContain("refresh_retry");
    expect(loc).toContain("tab=1");
    expect(setCookies(res)).toContain(sessionCookie + "=");
  });

  test("successful rotation to a plain next sets the cookie and adds no marker", async () => {
    upstreamImpl = async () => new Response(JSON.stringify({ access_token: "acc-new", refresh_token: "ref-new", expires_in: 900 }), { status: 200 });
    const res = await GET(req("/settings"));
    expect(res.headers.get("location")).toContain("/settings");
    expect(res.headers.get("location")).not.toContain("refresh_retry");
    expect(setCookies(res)).toContain(sessionCookie + "=");
  });
});
