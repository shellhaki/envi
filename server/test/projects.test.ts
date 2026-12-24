import { describe, expect, test } from "bun:test";
import { run } from "../scripts/reencrypt";
import { call, ENCRYPTION_KEY, newProject, newUser, testDeps, type TestDeps } from "./helpers";

describe("project descriptions and environment counts", () => {
  test("creating with a description persists it; missing means empty", async () => {
    const deps = await testDeps();
    const user = await newUser(deps);
    const withDesc = await call(deps, "/projects", { method: "POST", token: user.token, body: { org_id: user.orgId, name: "described", description: "Stores the receipts." } });
    expect(withDesc.status).toBe(201);
    expect(withDesc.json.Description).toBe("Stores the receipts.");
    const plain = await call(deps, "/projects", { method: "POST", token: user.token, body: { org_id: user.orgId, name: "plain" } });
    expect(plain.status).toBe(201);
    expect(plain.json.Description).toBe("");
    const list = await call(deps, "/projects", { token: user.token });
    const byName = Object.fromEntries(list.json.map((p: any) => [p.Name, p]));
    expect(byName.described.Description).toBe("Stores the receipts.");
    expect(byName.plain.Description).toBe("");
  });

  test("listing returns the environment count, 1 for a fresh project", async () => {
    const deps = await testDeps();
    const user = await newUser(deps);
    const { project } = await newProject(deps, user);
    expect(project.Environments).toBe(1);
    const countOf = async () => (await call(deps, "/projects", { token: user.token })).json.find((p: any) => p.ID === project.ID).Environments;
    expect(await countOf()).toBe(1);
    const added = await call(deps, `/projects/${project.ID}/environments`, { method: "POST", token: user.token, body: { name: "prod", is_production: true } });
    expect(added.status).toBe(201);
    expect(await countOf()).toBe(2);
  });
});

describe("projects and file keys", () => {
  // The settings a server goes through: only the server key, then a file key secret beside it, then the
  // server key gone.
  const FILE_SECRET = "f".repeat(32), PRELOGIN = "p".repeat(32);
  const before = { encryptionKey: ENCRYPTION_KEY, preloginSecret: "", fileKeySecret: "" };
  const during = { ...before, fileKeySecret: FILE_SECRET };
  const after = { encryptionKey: "", preloginSecret: PRELOGIN, fileKeySecret: FILE_SECRET };
  const withConfig = (deps: TestDeps, config: object): TestDeps => ({ ...deps, config: { ...deps.config, ...config } });
  const quiet = () => {};

  test("a file key survives the switch away from the server key", async () => {
    const deps = await testDeps();
    const user = await newUser(deps);
    const make = async (config: object) => (await call(withConfig(deps, config), "/projects", { method: "POST", token: user.token, body: { org_id: user.orgId, name: crypto.randomUUID(), kind: "local" } })).json.ID;
    const read = (config: object, id: string) => call(withConfig(deps, config), `/projects/${id}/file-key`, { token: user.token });
    const sealed = async (id: string) => Buffer.from((await deps.db.one(`SELECT file_key_sealed FROM projects WHERE id = $1`, [id]))!.file_key_sealed).toString("hex");

    const old = await make(before);
    const key = (await read(before, old)).json.key;
    // Setting either new secret beside the server key breaks nothing, even before the move.
    expect((await read(during, old)).json.key).toBe(key);
    expect((await read({ ...before, preloginSecret: PRELOGIN }, old)).json.key).toBe(key);
    // Without the move, dropping the server key would lose it. Cutover refuses to get there.
    expect((await read(after, old)).status).toBe(500);
    await expect(run(withConfig(deps, before), { cutover: true, log: quiet })).rejects.toThrow("ENVI_FILE_KEY_SECRET is required");
    await expect(run(withConfig(deps, during), { cutover: true, log: quiet })).rejects.toThrow("run --file-keys first");

    const untouched = await sealed(old);
    await run(withConfig(deps, during), { fileKeys: true, dryRun: true, log: quiet });
    expect(await sealed(old)).toBe(untouched);

    expect((await run(withConfig(deps, during), { fileKeys: true, log: quiet })).ok).toBe(true);
    expect((await read(after, old)).json.key).toBe(key);
    const again = await run(withConfig(deps, during), { fileKeys: true, log: quiet });
    expect(again.counts["file keys moved"]).toBe(0);

    // New projects use the file key secret from the start.
    const fresh = await make(during);
    expect((await read(after, fresh)).json.key).toBe((await read(during, fresh)).json.key);
  });

  test("a file key that no secret opens is reported and left alone", async () => {
    const deps = await testDeps();
    const user = await newUser(deps);
    const made = await call(withConfig(deps, { ...before, encryptionKey: "x".repeat(32) }), "/projects", { method: "POST", token: user.token, body: { org_id: user.orgId, name: "lost", kind: "local" } });
    const lines: string[] = [];
    const result = await run(withConfig(deps, during), { fileKeys: true, log: (line) => lines.push(line) });
    expect(result.ok).toBe(false);
    expect(lines.join("\n")).toContain(made.json.ID);
    const key = await call(withConfig(deps, { ...before, encryptionKey: "x".repeat(32) }), `/projects/${made.json.ID}/file-key`, { token: user.token });
    expect(key.status).toBe(200);
    await deps.db.exec(`DELETE FROM projects WHERE id = $1`, [made.json.ID]); // later tests move every key
  });

  test("kind local is legacy: normal project with a file key; any project can create one, audited", async () => {
    const deps = await testDeps();
    const user = await newUser(deps);

    const local = await call(deps, "/projects", { method: "POST", token: user.token, body: { org_id: user.orgId, name: "localp", kind: "local" } });
    expect(local.status).toBe(201);
    expect(local.json.Kind).toBe("cloud");
    expect(local.json.HasFileKey).toBe(true);

    const key1 = await call(deps, `/projects/${local.json.ID}/file-key`, { token: user.token });
    expect(key1.status).toBe(200);
    expect(Buffer.from(key1.json.key, "base64").length).toBe(32);

    const key2 = await call(deps, `/projects/${local.json.ID}/file-key`, { token: user.token });
    expect(key2.json.key).toBe(key1.json.key); // stable: one key per project

    const cloud = await call(deps, "/projects", { method: "POST", token: user.token, body: { org_id: user.orgId, name: "cloudp" } });
    expect(cloud.json.Kind).toBe("cloud");
    expect(cloud.json.HasFileKey).toBe(false);
    expect((await call(deps, `/projects/${cloud.json.ID}/file-key`, { token: user.token })).status).toBe(404);
    const created = await call(deps, `/projects/${cloud.json.ID}/file-key`, { method: "POST", token: user.token });
    expect(created.status).toBe(201);
    expect(Buffer.from(created.json.key, "base64").length).toBe(32);
    const again = await call(deps, `/projects/${cloud.json.ID}/file-key`, { method: "POST", token: user.token });
    expect(again.status).toBe(200);
    expect(again.json.key).toBe(created.json.key);
    const audit = await call(deps, `/orgs/${user.orgId}/audit-events`, { token: user.token });
    const actions = audit.json.map((e: any) => e.action);
    expect(actions).toContain("file_key.create");
    expect(actions).toContain("file_key.read");

    const bad = await call(deps, "/projects", { method: "POST", token: user.token, body: { org_id: user.orgId, name: "badp", kind: "weird" } });
    expect(bad.status).toBe(400);

    const stranger = await newUser(deps);
    expect((await call(deps, `/projects/${local.json.ID}/file-key`, { token: stranger.token })).status).toBe(403);
  });
});

test("workspace count includes only live secrets in visible projects", async () => {
  const deps = await testDeps();
  const owner = await newUser(deps);
  const stranger = await newUser(deps);
  const count = async (token: string) => (await call(deps, "/projects?summary=counts", { token })).json;
  expect(await count(owner.token)).toEqual({ secrets: 0, keys: 0 });
  for (const name of ["first", "second"]) {
    const { env } = await newProject(deps, owner, name);
    const path = `/environments/${env.ID}/secrets`;
    expect((await call(deps, path, { method: "PUT", token: owner.token, body: { API_KEY: "one", LOG_LEVEL: "info", REMOVE_TOKEN: "two" } })).status).toBe(204);
    expect((await call(deps, path + "/REMOVE_TOKEN", { method: "DELETE", token: owner.token })).status).toBe(204);
  }
  expect(await count(owner.token)).toEqual({ secrets: 4, keys: 2 });
  expect(await count(stranger.token)).toEqual({ secrets: 0, keys: 0 });
});
