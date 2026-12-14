import { describe, expect, test } from "bun:test";
import { call, newProject, newUser, testDeps } from "./helpers";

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
