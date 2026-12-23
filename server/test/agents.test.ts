import { test, expect } from "bun:test";
import { call, newProject, newUser, testDeps } from "./helpers";
import { passwordUser } from "./passwords.test";

test("agents enforce named permissions, one-time decisions and revocation after cutover", async () => {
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
  const fetchBefore = globalThis.fetch;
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
    expect(current.mcp.instructions).toContain("select the matching environment");
    const temporary = (await admin("rotate", { agent: permanent.id, days: 17 })).json;
    const expiry = (await invoke("whoami", {}, temporary.key)).json.agent.expires_at;
    expect(Math.round((Date.parse(expiry) - Date.now()) / 86400000)).toBe(17);
    expect((await invoke("whoami", {}, permanent.key)).status).toBe(403);
    const role = (
      await admin("role", { name: "runner", permissions: ["discover", "use"] })
    ).json.id;
    const scope = {
      role,
      agent,
      env: env.ID,
      secret: "GH",
      repository: "org/repo",
      approval: true,
    };
    expect((await admin("grant", scope)).status).toBe(200);
    const grant = (await invoke("discover")).json.grants[0].id;
    expect((await invoke("read", { grant })).status).toBe(403);
    const request = (await invoke("use", { grant })).json.request;
    expect((await admin("approve", { agent, request })).status).toBe(200);
    globalThis.fetch = Object.assign(
      async () =>
        Response.json({
          workflow_runs: [{ conclusion: "success", extra: "synthetic-marker" }],
        }),
      fetchBefore,
    );
    const results = await Promise.all([
      invoke("use", { grant, request }),
      invoke("use", { grant, request }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 403]);
    expect(results.find((r) => r.status === 200)?.json).toEqual({
      status: "success",
    });
    const writer = (
      await admin("role", {
        name: "writer",
        permissions: ["create", "update", "read", "delete", "activity"],
      })
    ).json.id;
    expect((await admin("grant", { ...scope, role: writer })).status).toBe(400);
    expect(
      (
        await admin("grant", {
          ...scope,
          role: writer,
          reveal: true,
          approval: false,
        })
      ).status,
    ).toBe(200);
    expect((await invoke("use", { grant })).status).toBe(403);
    const g = { grant: (await invoke("discover")).json.grants[0].id };
    expect((await invoke("read", g)).json.value).toBe("synthetic-marker");
    expect((await invoke("create", { ...g, value: "new" })).status).toBe(409);
    expect((await invoke("update", { ...g, value: "next" })).status).toBe(200);
    expect((await invoke("delete", g)).status).toBe(200);
    const gen = {...g,operation:"generate",length:48};
    const ticket = (await invoke("rotation",gen)).json.request;
    expect((await admin("approve",{agent,request:ticket})).status).toBe(200);
    expect((await invoke("rotation",{...gen,length:36,request:ticket})).status).toBe(403);
    expect((await invoke("rotation",{...gen,request:ticket})).json).toEqual({ok:true});
    expect((await invoke("read",g)).json.value).toHaveLength(48);
    const schedule = {...g,operation:"enable",interval_days:7};
    const decision = (await invoke("rotation",schedule)).json.request;
    expect((await admin("approve",{agent,request:decision})).status).toBe(200);
    expect((await invoke("rotation",{...schedule,interval_days:1,request:decision})).status).toBe(403);
    expect((await invoke("rotation",{...schedule,request:decision})).status).toBe(200);
    expect((await invoke("rotation",{...g,operation:"status"})).json).toMatchObject({enabled:true,interval_days:7});
    expect((await invoke("rotation",{...schedule,request:decision})).status).toBe(403);
    expect((await invoke("delete",g)).status).toBe(200);
    expect((await invoke("create", { ...g, value: "again" })).status).toBe(200);
    expect((await invoke("read", g)).json.value).toBe("again");
    expect(
      (await call(deps, "/agents", { token: owner.token })).text,
    ).not.toContain("synthetic-marker");
    expect(
      (await admin("grant", { ...scope, role: writer, reveal: true })).status,
    ).toBe(200);
    const changed = (await invoke("discover")).json.grants[0].id;
    const proposal = { grant: changed, value: "replacement" };
    const pending = (await invoke("update", proposal)).json.request;
    expect((await admin("approve", { agent, request: pending })).status).toBe(
      200,
    );
    expect(
      (
        await invoke("update", {
          ...proposal,
          value: "different",
          request: pending,
        })
      ).status,
    ).toBe(403);
    expect(
      (await invoke("update", { ...proposal, request: pending })).status,
    ).toBe(200);
    expect(
      (
        await admin("role", {
          role: writer,
          name: "writer",
          permissions: ["read", "use"],
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await admin("role", {
          role: writer,
          name: "reader",
          permissions: ["read"],
        })
      ).status,
    ).toBe(200);
    expect((await invoke("update", proposal)).status).toBe(403);
    const url = "https://status.example.test/health";
    expect((await admin("grant", { ...scope, repository: url })).status).toBe(
      400,
    );
    deps.config.agentEndpoints = [url];
    expect(
      (await admin("grant", { ...scope, repository: url, approval: false }))
        .status,
    ).toBe(200);
    const check = { grant: (await invoke("discover")).json.grants[0].id };
    expect((await invoke("use", check)).json).toEqual({ status: "success" });
    deps.config.agentEndpoints = [];
    expect((await invoke("use", check)).status).toBe(502);
    expect((await admin("suspend", { agent })).status).toBe(200);
    expect((await invoke("whoami")).status).toBe(403);
    expect((await admin("resume", { agent })).status).toBe(200);
    const rotated = (await admin("rotate", { agent })).json.key;
    expect((await invoke("discover")).status).toBe(403);
    expect((await invoke("discover", {}, rotated)).json.grants).toEqual([]);
    await admin("revoke", { agent });
    expect((await invoke("whoami", {}, rotated)).status).toBe(403);
  } finally {
    globalThis.fetch = fetchBefore;
    await deps.db.exec("UPDATE encryption_state SET phase='master'");
  }
});
