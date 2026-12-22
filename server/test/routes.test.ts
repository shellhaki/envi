import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { app } from "../src/app";
import { canAnnounce, canManage, operator, signedIn } from "../src/middleware";
import { instanceAdmin } from "../src/routes/instance";
import { vaultOwner } from "../src/routes/vault";

// docs/ENDPOINTS.md is the API contract. Each row: | METHOD | `path` | middleware | input | description |
function documented() {
  const text = readFileSync(new URL("../../docs/ENDPOINTS.md", import.meta.url), "utf8");
  return text
    .split("\n")
    .filter((line) => /^\| (GET|POST|PUT|PATCH|DELETE) \|/.test(line))
    .map((line) => {
      const [, method, path, middleware] = line.split("|").map((cell) => cell.trim());
      return { route: `${method} ${path.replaceAll("`", "")}`, middleware };
    });
}

function served() {
  const handlers = new Map<string, unknown[]>();
  for (const r of app.routes) {
    if (r.method === "ALL") continue; // app-wide middleware (security headers), not a route
    const key = `${r.method} ${r.path}`;
    handlers.set(key, [...(handlers.get(key) ?? []), r.handler]);
  }
  return handlers;
}

test("every route is documented in ENDPOINTS.md, and nothing more", () => {
  expect([...served().keys()].sort()).toEqual(documented().map((d) => d.route).sort());
});

test("the documented middleware is the middleware that runs", () => {
  const needs: Record<string, unknown[]> = {
    none: [],
    Signature: [],
    Auth: [signedIn],
    Owner: [signedIn],
    "signedIn, vaultOwner": [signedIn, vaultOwner],
    Operator: [signedIn, operator],
    Manage: [signedIn, operator, canManage],
    Announce: [signedIn, operator, canAnnounce],
    "Instance admin": [signedIn, instanceAdmin],
  };
  const routes = served();
  for (const { route, middleware } of documented()) {
    const chain = routes.get(route)!;
    const guards = chain.filter((h) => [signedIn, operator, canManage, canAnnounce, instanceAdmin, vaultOwner].includes(h as never));
    expect({ route, guards }).toEqual({ route, guards: needs[middleware] });
  }
});

test("api replies carry security headers and are never stored", async () => {
  const { testDeps, call } = await import("./helpers");
  const deps = await testDeps();
  const health = await call(deps, "/health");
  expect(health.status).toBe(200);
  expect(health.headers.get("cache-control")).toBe("no-store");
  expect(health.headers.get("x-content-type-options")).toBe("nosniff");
  expect(health.headers.get("x-frame-options")).toBeTruthy();
});
