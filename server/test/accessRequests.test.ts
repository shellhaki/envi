import { describe, expect, test } from "bun:test";
import { call, newProject, newUser, testDeps } from "./helpers";

describe("access requests", () => {
  test("someone asks, the owner is emailed, approves, and they're in", async () => {
    const deps = await testDeps();
    const owner = await newUser(deps, "owner");
    const dev = await newUser(deps, "dev");
    const { project, env } = await newProject(deps, owner, "northwind");
    await call(deps, `/environments/${env.ID}/secrets`, { method: "PUT", token: owner.token, body: { K: "v" } });

    const asked = await call(deps, `/projects/${project.ID}/access-requests`, { method: "POST", token: dev.token, body: { environment_id: env.ID } });
    expect(asked.status).toBe(201);
    const email = deps.mailer.sent.findLast((m) => m.to === owner.email)!;
    expect(email.subject).toBe(`${dev.email} asked for access to northwind`);
    expect(email.text).toContain("/access-requests");

    // Asking again returns the open request and emails nobody.
    const before = deps.mailer.sent.length;
    const again = await call(deps, `/projects/${project.ID}/access-requests`, { method: "POST", token: dev.token, body: {} });
    expect(again.status).toBe(200);
    expect(again.json.id).toBe(asked.json.id);
    expect(deps.mailer.sent.length).toBe(before);

    const list = await call(deps, "/access-requests", { token: owner.token });
    expect(list.json).toEqual([{
      id: asked.json.id, project_id: project.ID, project_name: "northwind", environment_id: env.ID,
      environment_name: "default", email: dev.email, created_at: expect.any(String),
    }]);

    expect((await call(deps, `/environments/${env.ID}/secrets`, { token: dev.token })).status).toBe(403);
    const approved = await call(deps, `/access-requests/${asked.json.id}/approve`, { method: "POST", token: owner.token, body: { permission: "write" } });
    expect(approved.status).toBe(204);
    expect((await call(deps, `/environments/${env.ID}/secrets`, { token: dev.token })).json).toEqual({ K: "v" });
    expect((await call(deps, `/environments/${env.ID}/secrets`, { method: "PUT", token: dev.token, body: { D: "1" } })).status).toBe(204);
    expect(deps.mailer.sent.findLast((m) => m.to === dev.email)!.subject).toBe("You have access to northwind on Envi");

    expect((await call(deps, "/access-requests", { token: owner.token })).json).toEqual([]);
    expect((await call(deps, `/access-requests/${asked.json.id}/approve`, { method: "POST", token: owner.token, body: {} })).status).toBe(404);
    expect((await call(deps, `/projects/${project.ID}/access-requests`, { method: "POST", token: dev.token, body: {} })).status).toBe(409);
  });

  test("approved without an environment means every non-production one", async () => {
    const deps = await testDeps();
    const owner = await newUser(deps);
    const dev = await newUser(deps);
    const { project, env } = await newProject(deps, owner);
    const prod = await call(deps, `/projects/${project.ID}/environments`, { method: "POST", token: owner.token, body: { name: "prod", is_production: true } });
    const asked = await call(deps, `/projects/${project.ID}/access-requests`, { method: "POST", token: dev.token, body: { environment_id: crypto.randomUUID() } });
    expect(asked.status).toBe(201);
    await call(deps, `/access-requests/${asked.json.id}/approve`, { method: "POST", token: owner.token, body: {} });
    expect((await call(deps, `/environments/${env.ID}/secrets`, { token: dev.token })).status).toBe(200);
    expect((await call(deps, `/environments/${prod.json.ID}/secrets`, { token: dev.token })).status).toBe(403);
    // read by default
    expect((await call(deps, `/environments/${env.ID}/secrets`, { method: "PUT", token: dev.token, body: { D: "1" } })).status).toBe(403);
  });

  test("a denial is final for a day", async () => {
    const deps = await testDeps();
    const owner = await newUser(deps);
    const dev = await newUser(deps);
    const { project } = await newProject(deps, owner);
    const asked = await call(deps, `/projects/${project.ID}/access-requests`, { method: "POST", token: dev.token });
    expect((await call(deps, `/access-requests/${asked.json.id}/deny`, { method: "POST", token: owner.token })).status).toBe(204);
    expect((await call(deps, "/access-requests", { token: owner.token })).json).toEqual([]);
    const retry = await call(deps, `/projects/${project.ID}/access-requests`, { method: "POST", token: dev.token });
    expect(retry.status).toBe(429);
    expect(retry.json.error).toContain("declined");
  });

  test("only the project's managers see and decide requests", async () => {
    const deps = await testDeps();
    const owner = await newUser(deps);
    const dev = await newUser(deps);
    const reader = await newUser(deps);
    const stranger = await newUser(deps);
    const { project } = await newProject(deps, owner);
    const invited = await call(deps, `/projects/${project.ID}/invitations`, { method: "POST", token: owner.token, body: { email: reader.email } });
    await call(deps, "/invitations/accept", { method: "POST", token: reader.token, body: { token: invited.json.Token } });
    const asked = await call(deps, `/projects/${project.ID}/access-requests`, { method: "POST", token: dev.token });

    for (const someone of [reader, stranger, dev]) {
      expect((await call(deps, "/access-requests", { token: someone.token })).json).toEqual([]);
      expect((await call(deps, `/access-requests/${asked.json.id}/approve`, { method: "POST", token: someone.token, body: {} })).status).toBe(403);
      expect((await call(deps, `/access-requests/${asked.json.id}/deny`, { method: "POST", token: someone.token })).status).toBe(403);
    }
    // A failed attempt leaves the request open.
    expect((await call(deps, "/access-requests", { token: owner.token })).json.length).toBe(1);
    expect((await call(deps, `/access-requests/${asked.json.id}/approve`, { method: "POST", token: owner.token, body: { permission: "root" } })).status).toBe(400);
  });

  test("bad requests", async () => {
    const deps = await testDeps();
    const owner = await newUser(deps);
    const { project } = await newProject(deps, owner);
    const ask = (id: string) => call(deps, `/projects/${id}/access-requests`, { method: "POST", token: owner.token, body: {} });
    expect((await ask(project.ID)).status).toBe(409);
    expect((await ask(crypto.randomUUID())).status).toBe(404);
    expect((await ask("not-a-uuid")).status).toBe(404);
    expect((await call(deps, `/projects/${project.ID}/access-requests`, { method: "POST" })).status).toBe(401);
    expect((await call(deps, "/access-requests/not-a-uuid/deny", { method: "POST", token: owner.token })).status).toBe(404);
  });

  test("many asks in an hour are refused", async () => {
    const deps = await testDeps();
    const dev = await newUser(deps);
    const owners = await Promise.all(Array.from({ length: 11 }, () => newUser(deps)));
    const projects = await Promise.all(owners.map((o) => newProject(deps, o)));
    const codes = [];
    for (const { project } of projects) {
      codes.push((await call(deps, `/projects/${project.ID}/access-requests`, { method: "POST", token: dev.token })).status);
    }
    expect(codes.slice(0, 10).every((c) => c === 201)).toBe(true);
    expect(codes[10]).toBe(429);
  });
});
