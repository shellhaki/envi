import { expect, spyOn, test } from "bun:test";
import { call, newUser, testDeps } from "./helpers";
import { syncVercelEnvironments } from "../src/services/vercel";

test("Vercel imports only selected projects and syncs owned Preview variables", async () => {
  const deps = await testDeps();
  const owner = await newUser(deps);
  const stranger = await newUser(deps);
  deps.config = { ...deps.config, vercel: {
    clientId: "oac_fixture", secret: "fixture-secret", slug: "envi", syncKey: "19".repeat(32), dashboardTeam: "",
  } };
  const remote = new Map<string, Record<string, unknown>>();
  const actions: string[] = [];
  const fetch = spyOn(globalThis, "fetch").mockImplementation((async (input: Parameters<typeof globalThis.fetch>[0], init?: Parameters<typeof globalThis.fetch>[1]) => {
    const url = new URL(String(input));
    if (url.origin !== "https://api.vercel.com") throw new Error("Unexpected test request");
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" && init.body.startsWith("{") ? JSON.parse(init.body) : {};
    const reply = (value: unknown, status = 200) => Response.json(value, { status });
    if (url.pathname === "/v2/oauth/access_token") {
      const form = new URLSearchParams(String(init?.body));
      return form.has("code") ? reply({ installation_id: "icfg_fixture", team_id: "team_fixture" })
        : reply({ access_token: "fixture-installation-token" });
    }
    if (url.pathname === "/v1/integrations/configuration/icfg_fixture") {
      return reply({ projectSelection: "selected", projects: ["prj_fixture"] });
    }
    if (url.pathname === "/v9/projects/prj_fixture") return reply({ id: "prj_fixture", name: "waitlist" });
    if (url.pathname === "/v9/projects/prj_fixture/env") return reply({ envs: [...remote.values()] });
    if (url.pathname === "/v10/projects/prj_fixture/env" && method === "POST") {
      expect(body.target).toEqual(["preview"]);
      expect(body.type).toBe("sensitive");
      const created = { ...body, id: "env_fixture" };
      remote.set(created.id, created);
      actions.push("create");
      return reply({ created, failed: [] }, 201);
    }
    if (url.pathname === "/v9/projects/prj_fixture/env/env_fixture" && method === "PATCH") {
      remote.set("env_fixture", { ...remote.get("env_fixture"), ...body });
      actions.push("update");
      return reply({});
    }
    if (url.pathname === "/v9/projects/prj_fixture/env/env_fixture" && method === "DELETE") {
      remote.delete("env_fixture");
      actions.push("delete");
      return new Response(null, { status: 204 });
    }
    if (url.pathname === "/v6/deployments") {
      return reply({ deployments: [{ projectId: "prj_fixture", uid: "dpl_prior", name: "waitlist", target: null }] });
    }
    if (url.pathname === "/v13/deployments" && method === "POST") {
      expect(body.target).toBe("staging");
      expect(body.project).toBe("prj_fixture");
      actions.push("deploy");
      return reply({ id: "dpl_new", target: "staging" });
    }
    throw new Error("Unexpected Vercel operation: " + method + " " + url.pathname);
  }) as typeof globalThis.fetch);
  try {
    const manage = (body: object, token = owner.token) => call(deps, "/integrations/vercel", { method: "POST", body, token });
    expect((await manage({ action: "start", org: owner.orgId }, stranger.token)).status).toBe(403);
    const { attempt } = (await manage({ action: "start", org: owner.orgId })).json;
    expect((await manage({ action: "callback", attempt, code: "synthetic-code", state: "wrong" })).status).toBe(400);
    expect((await manage({ action: "callback", attempt, code: "synthetic-code", state: attempt })).status).toBe(200);
    expect((await manage({ action: "connect", attempt })).json.imported).toBe(1);
    expect((await manage({ action: "connect", attempt })).status).toBe(409);
    const dashboard = (await call(deps, "/integrations/vercel", { token: owner.token })).json;
    expect(dashboard.mappings.map((item: { target: string }) => item.target)).toEqual(["development", "preview", "production"]);
    const preview = dashboard.mappings[1];
    const endpoint = "/environments/" + preview.environment_id + "/secrets";
    const put = (value: string) => call(deps, endpoint, { token: owner.token, method: "PUT", body: { API_KEY: value } });
    await syncVercelEnvironments(deps);
    expect(actions).toEqual([]);
    // Preserve a provider variable first created outside this environment mapping.
    remote.set("unmanaged", { id: "unmanaged", key: "UNMANAGED", target: ["preview"], comment: "manual" });
    await deps.db.exec("UPDATE encryption_state SET phase='escrow' WHERE id=1");
    expect((await manage({ action: "configure", mapping: preview.id, enabled: true, redeploy: true })).status).toBe(200);
    await deps.settle();
    const grant = await deps.db.one("SELECT encryption,sealed_key FROM vercel_environments WHERE id=$1", [preview.id]);
    expect(grant?.encryption).toBe("dek");
    expect(grant?.sealed_key).toBeTruthy();
    expect((await put("example-first")).status).toBe(204);
    await syncVercelEnvironments(deps);
    expect(remote.get("env_fixture")?.value).toBe("example-first");
    expect((await put("example-second")).status).toBe(204);
    await syncVercelEnvironments(deps);
    expect(remote.get("env_fixture")?.value).toBe("example-second");
    expect((await call(deps, endpoint + "/API_KEY", { token: owner.token, method: "DELETE" })).status).toBe(204);
    await syncVercelEnvironments(deps);
    expect(actions).toEqual(["create", "deploy", "update", "deploy", "delete", "deploy"]);
    expect([...remote.keys()]).toEqual(["unmanaged"]);
    expect((await manage({ action: "disconnect", installation: preview.installation })).status).toBe(200);
    expect((await put("unlinked")).status).toBe(204);
    await syncVercelEnvironments(deps);
    expect(actions).toHaveLength(6);
  } finally {
    await deps.db.exec("UPDATE encryption_state SET phase='master' WHERE id=1");
    fetch.mockRestore();
  }
});
