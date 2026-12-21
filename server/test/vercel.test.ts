import { expect, spyOn, test } from "bun:test";
import { call, newUser, testDeps } from "./helpers";
import { syncVercelEnvironments, vercelClient } from "../src/services/vercel";

test("Vercel imports only selected projects and syncs owned Preview variables", async () => {
  const deps = await testDeps();
  const owner = await newUser(deps);
  const stranger = await newUser(deps);
  deps.config = { ...deps.config, vercel: {
    clientId: "oac_fixture", secret: "fixture-secret", slug: "envi", syncKey: "19".repeat(32), dashboardTeam: "",
  } };
  const remote = new Map<string, Record<string, unknown>>();
  const actions: string[] = [];
  let deploymentAvailable = false;
  const shared = ["prj_fixture"];
  const fetch = spyOn(globalThis, "fetch").mockImplementation((async (input: Parameters<typeof globalThis.fetch>[0], init?: Parameters<typeof globalThis.fetch>[1]) => {
    expect(init?.redirect).toBe("manual");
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
      expect(url.searchParams.has("teamId") && url.searchParams.has("slug")).toBe(false);
      return reply({ ownerId: url.searchParams.get("slug") === "my-team" || url.searchParams.get("teamId") === "team_fixture" ? "team_fixture" : "team_other",
        projectSelection: "selected", projects: shared });
    }
    if (url.pathname === "/v9/projects/prj_extra") return reply({ id: "prj_extra", name: "extra" });
    if (url.pathname === "/v1/projects/prj_fixture/env/private") {
      return reply({...remote.get("private"),value:"decrypted-fixture",decrypted:true});
    }
    if (url.pathname === "/v9/projects/prj_fixture") return reply({ id: "prj_fixture", name: "waitlist" });
    if (url.pathname === "/v9/projects/prj_fixture/env") return reply({ envs: [...remote.values()] });
    if (url.pathname === "/v10/projects/prj_fixture/env" && method === "POST") {
      expect(body.target).toEqual(["preview"]);
      expect(body.type).toBe("sensitive");
      const created = { ...body, id: "env_fixture", updatedAt: 101 };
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
      if (!deploymentAvailable) return reply({ deployments: [] });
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
    const start = (team: string) => manage({ action: "start", org: owner.orgId, team });
    for (const team of ["", "../other", "bad?x", "team@other.com"]) {
      expect((await start(team)).status).toBe(400);
    }
    const other = (await start("other-team")).json.attempt;
    expect((await manage({ action: "callback", attempt: other, code: "other-code" })).status).toBe(200);
    expect((await manage({ action: "connect", attempt: other })).status).toBe(409);
    expect(await deps.db.one("SELECT id FROM vercel_installations WHERE org_id=$1", [owner.orgId])).toBeFalsy();
    const { attempt, url } = (await start("my-team")).json;
    expect(url).toBe("https://vercel.com/my-team/~/integrations/envi");
    expect((await manage({ action: "callback", attempt, code: "synthetic-code" }, stranger.token)).status).toBe(403);
    expect((await manage({ action: "callback", attempt, code: "synthetic-code", state: "wrong" })).status).toBe(400);
    expect((await manage({ action: "callback", attempt, code: "synthetic-code", state: null })).status).toBe(200);
    expect((await manage({ action: "callback", attempt, code: "other-code" })).status).toBe(400);
    expect((await manage({ action: "connect", attempt })).json.imported).toBe(1);
    expect((await manage({ action: "connect", attempt })).status).toBe(409);
    const dashboard = (await call(deps, "/integrations/vercel", { token: owner.token })).json;
    expect(dashboard.mappings.map((item: { target: string }) => item.target)).toEqual(["development", "preview", "production"]);
    const preview = dashboard.mappings[1];
    const extraEnv = await deps.db.one("INSERT INTO environments (project_id,name) VALUES ($1,'staging') RETURNING id",[preview.project_id]);
    const map = {action:"map",mapping:preview.id,environment:extraEnv!.id};
    expect((await manage(map,stranger.token)).status).toBe(409);
    expect((await manage({...map,mapping:dashboard.mappings[2].id})).status).toBe(409);
    expect((await manage(map)).status).toBe(200);
    expect((await manage({...map,environment:preview.environment_id})).status).toBe(200);
    const discovery = {action:"discover",installation:preview.installation};
    expect((await manage(discovery,stranger.token)).status).toBe(403);
    await deps.db.exec("UPDATE vercel_installations SET team_slug=NULL WHERE id=$1",[preview.installation]);
    shared.push("prj_extra");
    expect((await manage(discovery)).json.projects).toEqual([{id:"prj_extra",name:"extra"}]);
    const add = {...discovery,action:"addProjects"};
    expect((await manage({...add,projects:["prj_unknown"]})).status).toBe(400);
    expect((await manage({...add,projects:["prj_extra"]})).status).toBe(200);
    expect((await manage(discovery)).json.projects).toEqual([]);
    const development = dashboard.mappings[0];
    remote.set("private",{key:"DATABASE_URL",id:"private",target:["development"],type:"encrypted",value:"cipher-fixture",decrypted:false,updatedAt:44});
    remote.set("hidden",{key:"MAIL_KEY",id:"hidden",target:["development"],type:"sensitive"});
    remote.set("shared",{key:"SHARED",id:"shared",target:["development","production"],type:"plain"});
    const inventory = {action:"inventory",mapping:development.id};
    expect((await manage(inventory,stranger.token)).status).toBe(409);
    const vars = (await manage(inventory)).json.variables;
    expect(vars[0]).toEqual({key:"DATABASE_URL",reason:null});
    expect(vars[1].reason).toBeTruthy();
    expect(vars[2].reason).toBeTruthy();
    const take = {...inventory,action:"import",keys:["DATABASE_URL"]};
    expect((await manage({...take,mapping:preview.id})).status).toBe(409);
    expect((await manage({...take,keys:["MAIL_KEY"]})).status).toBe(409);
    expect((await manage(take)).json.imported).toBe(1);
    expect((await manage(take)).status).toBe(409);
    expect((await call(deps,"/environments/"+development.environment_id+"/secrets/snapshot",{token:owner.token})).json.values.DATABASE_URL).toBe("decrypted-fixture");
    remote.clear();
    const endpoint = "/environments/" + preview.environment_id + "/secrets";
    const put = (value: string) => call(deps, endpoint, { token: owner.token, method: "PUT", body: { API_KEY: value } });
    await syncVercelEnvironments(deps);
    expect(actions).toEqual([]);
    // Preserve a provider variable first created outside this environment mapping.
    remote.set("unmanaged", { id: "unmanaged", key: "UNMANAGED", target: ["preview"], comment: "manual" });
    await deps.db.exec("UPDATE encryption_state SET phase='escrow' WHERE id=1");
    expect((await manage({ action: "configure", mapping: preview.id, enabled: true, redeploy: true })).status).toBe(200);
    await deps.settle();
    expect((await manage(map)).status).toBe(409);
    const grant = await deps.db.one("SELECT encryption,sealed_key FROM vercel_environments WHERE id=$1", [preview.id]);
    expect(grant?.encryption).toBe("dek");
    expect(grant?.sealed_key).toBeTruthy();
    expect((await put("example-first")).status).toBe(204);
    await syncVercelEnvironments(deps);
    expect(remote.get("env_fixture")?.value).toBe("example-first");
    const status = async () => (await call(deps,"/integrations/vercel",{token:owner.token})).json.mappings.find((m:{id:string})=>m.id===preview.id);
    expect((await status()).error).toContain("initial deployment");
    deploymentAvailable = true;
    expect((await manage({action:"retry",mapping:preview.id})).status).toBe(200);
    await deps.settle();
    expect(actions).toEqual(["create","deploy"]);
    expect((await status()).history[0].result).toBe("Synced");
    remote.get("env_fixture")!.updatedAt=102;
    await deps.db.exec("UPDATE vercel_environments SET checked_at=now()-interval '1 hour' WHERE id=$1",[preview.id]);
    await syncVercelEnvironments(deps);
    expect((await status()).conflict_key).toBe("API_KEY");
    expect(actions).toEqual(["create","deploy"]);
    expect((await manage({action:"restore",mapping:preview.id,key:"OTHER"})).status).toBe(409);
    expect((await put("example-second")).status).toBe(204);
    await syncVercelEnvironments(deps);
    expect(remote.get("env_fixture")?.value).toBe("example-first");
    expect((await manage({action:"restore",mapping:preview.id,key:"API_KEY"})).status).toBe(200);
    await deps.settle();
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

test("Vercel token requests reject redirects in Workers", async () => {
  const fetch = spyOn(globalThis, "fetch").mockResolvedValue(
    Response.redirect("https://example.invalid/", 307),
  );
  try {
    await expect(vercelClient({
      clientId: "oac_fixture", secret: "fixture-secret", slug: "envi", syncKey: "19".repeat(32), dashboardTeam: "",
    }, "icfg_fixture", null)).rejects.toThrow("unexpected redirect");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][1]?.redirect).toBe("manual");
  } finally {
    fetch.mockRestore();
  }
});
