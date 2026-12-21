import { expect, test } from "bun:test";
import { call, newProject, newUser, testDeps } from "./helpers";

test("collaborator deadlines begin on acceptance and a pause blocks every grant for this project", async () => {
  const deps = await testDeps();
  const owner = await newUser(deps);
  const member = await newUser(deps);
  const { project, env } = await newProject(deps, owner);
  const projects = `/projects/${project.ID}`;
  const prod = await call(deps, `${projects}/environments`, {
    method: "POST", token: owner.token, body: { name: "prod", is_production: true },
  });
  const invite = async (environment_id: string, access_minutes: number | null, permission = "read") => {
    const reply = await call(deps, `${projects}/invitations`, {
      method: "POST", token: owner.token, body: { email: member.email, environment_id, access_minutes, permission },
    });
    expect(reply.status).toBe(201);
    await deps.db.exec("UPDATE invitations SET created_at = now() - interval '1 hour' WHERE id = $1", [reply.json.ID]);
    const accepted = await call(deps, "/invitations/accept", {
      method: "POST", token: member.token, body: { token: reply.json.Token },
    });
    expect(accepted.status).toBe(204);
  };
  await invite(env.ID, 40, "manage");
  await invite(prod.json.ID, null);

  const collaborators = () => call(deps, `${projects}/collaborators`, { token: owner.token });
  const list = (await collaborators()).json;
  const temporary = list.find((grant: { environment_id: string }) => grant.environment_id === env.ID);
  expect(Math.round((Date.parse(temporary.expires_at) - Date.now()) / 60_000)).toBe(40);
  const patch = (body: object, token = owner.token) =>
    call(deps, `${projects}/collaborators/${temporary.id}`, { method: "PATCH", token, body });
  const read = (id = env.ID) => call(deps, `/environments/${id}/secrets/snapshot`, { token: member.token });

  expect((await read()).status).toBe(200);
  expect((await read(prod.json.ID)).status).toBe(200);
  expect((await patch({ expires_in_minutes: null }, member.token)).status).toBe(404);
  expect((await patch({ expires_in_minutes: -1 })).status).toBe(400);
  const delegation = await call(deps, `${projects}/invitations`, {
    method: "POST", token: member.token, body: { email: "delegate@example.test", environment_id: env.ID },
  });
  expect(delegation.status).toBe(403);

  expect((await patch({ enabled: false })).status).toBe(204);
  expect((await collaborators()).json.map((grant: { status: string }) => grant.status)).toEqual(["disabled", "disabled"]);
  expect((await read()).status).toBe(403);
  expect((await read(prod.json.ID)).status).toBe(403);
  expect((await call(deps, `${projects}/keys`, { token: member.token })).status).toBe(403);
  expect((await patch({ enabled: true })).status).toBe(204);
  expect((await read()).status).toBe(200);

  await deps.db.exec("UPDATE access_grants SET expires_at = now() - interval '1 second' WHERE id = $1", [temporary.id]);
  expect((await collaborators()).json.find((grant: { id: string }) => grant.id === temporary.id).status).toBe("expired");
  expect((await read()).status).toBe(403);
  expect((await read(prod.json.ID)).status).toBe(200);

  const renewal = await call(deps, `${projects}/access-requests`, {
    method: "POST", token: member.token, body: { environment_id: env.ID },
  });
  expect(renewal.status).toBe(201);
  const approved = await call(deps, `/access-requests/${renewal.json.id}/approve`, {
    method: "POST", token: owner.token, body: { permission: "manage", access_minutes: 30 },
  });
  expect(approved.status).toBe(204);
  const renewed = (await collaborators()).json.find((grant: { id: string }) => grant.id === temporary.id);
  expect(Math.round((Date.parse(renewed.expires_at) - Date.now()) / 60_000)).toBe(30);
  expect((await patch({ expires_in_minutes: null })).status).toBe(204);
  expect((await read()).status).toBe(200);
});

test("agent expiry and suspension stop an already-issued key", async () => {
  const deps = await testDeps();
  const owner = await newUser(deps);
  const { project } = await newProject(deps, owner);
  const manage = (action: string, body: object) => call(deps, "/agents", {
    method: "POST", token: owner.token, body: { action, org: owner.orgId, ...body },
  });
  const created = await manage("create", { name: "build assistant", projects: [{ project: project.ID }] });
  expect(created.status).toBe(201);
  const { id: agent, key } = created.json;
  const invoke = (action = "whoami") => call(deps, `/agent/${action}`, { method: "POST", token: key, body: {} });
  expect((await invoke()).json.agent.expires_at).toBeNull();
  expect((await invoke("connections")).status).toBe(200);
  expect((await manage("edit_agent", { agent, name: "build assistant", expires_in_minutes: 30 })).status).toBe(200);
  expect(Math.round((Date.parse((await invoke()).json.agent.expires_at) - Date.now()) / 60_000)).toBe(30);

  expect((await manage("suspend", { agent })).status).toBe(200);
  expect((await invoke("connections")).status).toBe(403);
  expect((await invoke("runtime")).status).toBe(403);
  expect((await manage("resume", { agent })).status).toBe(200);
  expect((await invoke("connections")).status).toBe(200);

  await deps.db.exec("UPDATE agents SET expires_at = now() - interval '1 second' WHERE id = $1", [agent]);
  const dashboard = await call(deps, "/agents", { token: owner.token });
  expect(dashboard.json.agents[0].access_status).toBe("expired");
  expect((await invoke("connections")).status).toBe(403);
  expect((await manage("edit_agent", { agent, name: "build assistant", expires_in_minutes: null })).status).toBe(200);
  expect((await invoke()).json.agent.expires_at).toBeNull();
});
