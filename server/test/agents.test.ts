import { test, expect } from "bun:test";
import { call, newProject, newUser, testDeps } from "./helpers";
import { passwordUser } from "./passwords.test";

test("agents have their own key, expiry and access decisions, and no secret grants", async () => {
  const deps = await testDeps(),
    owner = await passwordUser(deps),
    stranger = await newUser(deps);
  const { env } = await newProject(deps, owner);
  const admin = (action: string, data: object = {}, token = owner.token) =>
    call(deps, "/agents", {
      method: "POST",
      token,
      body: { action, org: owner.orgId, ...data },
    });
  try {
    await deps.db.exec("UPDATE encryption_state SET phase='keys'");
    expect(
      (
        await call(deps, "/environments/" + env.ID + "/secrets", {
          method: "PUT",
          token: owner.token,
          body: { GH: "synthetic-marker" },
        })
      ).status,
    ).toBe(204);
    expect(
      (await admin("create", { name: "blocked" }, stranger.token)).status,
    ).toBe(403);
    const { id: agent, key } = (await admin("create", { name: "builder" }))
      .json;
    const invoke = (action: string, body: object = {}, token = key) =>
      call(deps, "/agent/" + action, { token, method: "POST", body });
    expect(
      (await call(deps, "/environments/" + env.ID + "/secrets", { token: key }))
        .status,
    ).toBe(401);
    for (const days of [0, 366, 1.5, "90"]) {
      expect((await admin("create", { name: "invalid", days })).status).toBe(400);
    }
    const permanent = (await admin("create", { name: "permanent", days: "never" })).json;
    const legacy = (await invoke("whoami", {}, permanent.key)).json;
    expect(legacy.agent.expires_at).toBeNull();
    expect(legacy.mcp.update_available).toBe(true);
    const current = (await invoke("whoami", { mcp_revision: legacy.mcp.latest_revision }, permanent.key)).json;
    expect(current.mcp.update_available).toBe(false);
    expect(current.mcp.instructions).toContain("how_to_get");
    expect(current.mcp.instructions).toContain("separate envi_placeholders calls");
    expect(current.mcp.instructions).toContain("the bell in the dashboard");
    const temporary = (await admin("rotate", { agent: permanent.id, days: 17 })).json;
    const expiry = (await invoke("whoami", {}, temporary.key)).json.agent.expires_at;
    expect(Math.round((Date.parse(expiry) - Date.now()) / 86400000)).toBe(17);
    expect((await invoke("whoami", {}, permanent.key)).status).toBe(403);

    // An access request is a message to the owner. The answer is final.
    const { id: request } = (await invoke("request", { reason: "Need the staging project" })).json;
    expect((await admin("approve", { agent, request }, stranger.token)).status).toBe(403);
    expect((await admin("deny", { agent, request })).status).toBe(200);
    expect((await admin("approve", { agent, request })).status).toBe(400);
    expect((await invoke("requests")).json.requests).toMatchObject([{ id: request, status: "denied" }]);

    // Roles and secret grants are gone. An older CLI that still offers their tools is told so.
    for (const action of ["role", "grant", "ungrant", "remove_role"])
      expect((await admin(action, { agent, name: "x", permissions: ["read"], env: env.ID, secret: "GH" })).status).toBe(400);
    for (const action of ["discover", "read", "use", "create", "update", "delete", "activity", "rotation"]) {
      const reply = await invoke(action, { grant: env.ID, value: "x" });
      expect([reply.status, reply.json.code]).toEqual([410, "removed"]);
    }
    expect((await invoke("anything-else")).status).toBe(400);
    const dashboard = await call(deps, "/agents", { token: owner.token });
    expect(dashboard.text).not.toContain("synthetic-marker");
    expect(dashboard.json).toMatchObject({ roles: [], grants: [] });

    expect((await admin("suspend", { agent })).status).toBe(200);
    expect((await invoke("whoami")).status).toBe(403);
    expect((await admin("resume", { agent })).status).toBe(200);
    const rotated = (await admin("rotate", { agent })).json.key;
    expect((await invoke("whoami")).status).toBe(403);
    expect((await invoke("whoami", {}, rotated)).status).toBe(200);
    await admin("revoke", { agent });
    expect((await invoke("whoami", {}, rotated)).status).toBe(403);
  } finally {
    await deps.db.exec("UPDATE encryption_state SET phase='master'");
  }
});
