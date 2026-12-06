import { describe, expect, test } from "bun:test";
import type { Live } from "../src/deps";
import { call, newProject, newUser, testDeps } from "./helpers";

// A stand-in for the Durable Object: records which projects were announced and who connected.
function fakeLive() {
  const changed: string[] = [];
  const connected: string[] = [];
  const live: Live = {
    changed: async (projectId) => void changed.push(projectId),
    connect: async (projectId) => { connected.push(projectId); return new Response(null, { status: 204 }); },
  };
  return { live, changed, connected };
}

const upgrade = { Upgrade: "websocket" };

describe("live updates", () => {
  test("a write to an environment announces its project once it succeeds", async () => {
    const deps = await testDeps();
    const f = fakeLive();
    deps.live = f.live;
    const user = await newUser(deps);
    const { project, env } = await newProject(deps, user);

    await call(deps, `/environments/${env.ID}/secrets`, { method: "PUT", token: user.token, body: { A: "1" } });
    await call(deps, `/environments/${env.ID}/secrets/A`, { method: "DELETE", token: user.token });
    await deps.settle();
    expect(f.changed).toEqual([project.ID, project.ID]);
  });

  test("deleting an environment still names its project", async () => {
    const deps = await testDeps();
    const f = fakeLive();
    deps.live = f.live;
    const user = await newUser(deps);
    const { project } = await newProject(deps, user);
    const env = await call(deps, `/projects/${project.ID}/environments`, { method: "POST", token: user.token, body: { name: "staging" } });
    expect((await call(deps, `/environments/${env.json.ID}`, { method: "DELETE", token: user.token })).status).toBe(204);
    await deps.settle();
    expect(f.changed).toEqual([project.ID, project.ID]);
  });

  test("reads and failed writes announce nothing", async () => {
    const deps = await testDeps();
    const f = fakeLive();
    deps.live = f.live;
    const owner = await newUser(deps);
    const stranger = await newUser(deps);
    const { project, env } = await newProject(deps, owner);
    await call(deps, `/projects/${project.ID}/environments`, { token: owner.token });
    await call(deps, `/environments/${env.ID}/secrets`, { method: "PUT", token: stranger.token, body: { A: "1" } });
    await call(deps, `/environments/${env.ID}/secrets/NOPE`, { method: "DELETE", token: owner.token });
    await deps.settle();
    expect(f.changed).toEqual([]);
  });

  test("only people who can see the project may watch it", async () => {
    const deps = await testDeps();
    const f = fakeLive();
    deps.live = f.live;
    const owner = await newUser(deps);
    const stranger = await newUser(deps);
    const { project } = await newProject(deps, owner);
    const path = `/projects/${project.ID}/live`;

    expect((await call(deps, path, { token: stranger.token, headers: upgrade })).status).toBe(403);
    expect((await call(deps, path, { headers: upgrade })).status).toBe(401);
    expect((await call(deps, path, { token: owner.token })).status).toBe(426);
    expect((await call(deps, path, { token: owner.token, headers: upgrade })).status).toBe(204);
    expect(f.connected).toEqual([project.ID]);
  });

  test("a server without live updates says so, and writes still work", async () => {
    const deps = await testDeps();
    const user = await newUser(deps);
    const { project, env } = await newProject(deps, user);
    const res = await call(deps, `/projects/${project.ID}/live`, { token: user.token, headers: upgrade });
    expect(res.status).toBe(501);
    expect(res.json.code).toBe("live_unavailable");
    expect((await call(deps, `/environments/${env.ID}/secrets`, { method: "PUT", token: user.token, body: { A: "1" } })).status).toBe(204);
  });
});
