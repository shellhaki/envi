import { describe, expect, test } from "bun:test";
import { call, newUser, testDeps } from "./helpers";

describe("onboarding", () => {
  test("a new account needs the welcome screen", async () => {
    const deps = await testDeps();
    const user = await newUser(deps, "fresh");
    const me = await call(deps, "/me", { token: user.token });
    expect(me.status).toBe(200);
    expect(me.json.Onboarded).toBe(false);
  });

  test("completing onboarding sticks and is idempotent", async () => {
    const deps = await testDeps();
    const user = await newUser(deps, "welcomed");
    expect((await call(deps, "/me/onboarded", { method: "POST", token: user.token })).status).toBe(204);
    expect((await call(deps, "/me", { token: user.token })).json.Onboarded).toBe(true);
    expect((await call(deps, "/me/onboarded", { method: "POST", token: user.token })).status).toBe(204);
    expect((await call(deps, "/me", { token: user.token })).json.Onboarded).toBe(true);
  });

  test("completing onboarding needs a session", async () => {
    const deps = await testDeps();
    expect((await call(deps, "/me/onboarded", { method: "POST" })).status).toBe(401);
  });

  test("one user's completion leaves another user gated", async () => {
    const deps = await testDeps();
    const first = await newUser(deps, "first");
    const second = await newUser(deps, "second");
    expect((await call(deps, "/me/onboarded", { method: "POST", token: first.token })).status).toBe(204);
    expect((await call(deps, "/me", { token: first.token })).json.Onboarded).toBe(true);
    expect((await call(deps, "/me", { token: second.token })).json.Onboarded).toBe(false);
  });
});
