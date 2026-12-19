import { expect, test } from "bun:test";
import { startSession } from "../src/services/sessions";
import { call, newUser, testDeps } from "./helpers";

test("Personal stores only catalog choices and keeps items private to the owner", async () => {
  const deps = await testDeps();
  const owner = await newUser(deps), other = await newUser(deps);
  const limited = await startSession(deps.db, owner.userId, { permission: "read" });
  const root = "/vault/personal/items";
  const request = (path = root, token = owner.token, method = "GET", body?: object) =>
    call(deps, path, { token, method, body });

  expect((await call(deps, root)).status).toBe(401);
  expect((await request(root, limited.access)).status).toBe(403);
  const initial = await request();
  expect(initial.json.items).toEqual([]);
  expect(initial.json.catalog.map((fixture: { kind: string }) => fixture.kind)).toEqual(["login", "login", "note", "note"]);
  expect(initial.headers.get("cache-control")).toBe("no-store");
  expect((await request(root, owner.token, "POST", { sample_key: "custom", password: "do-not-store" })).status).toBe(400);

  const addLogin = () => request(root, owner.token, "POST", { sample_key: "library", password: "do-not-store" });
  const created = await addLogin();
  expect(created.status).toBe(201);
  expect((await addLogin()).json.id).toBe(created.json.id);
  const note = await request(root, owner.token, "POST", { sample_key: "house" });
  const loginPath = root + "/" + created.json.id;
  const notePath = root + "/" + note.json.id;
  const list = await request();
  expect(list.json.items).toHaveLength(2);
  expect(list.text).not.toContain("Maple-Sample-Only!");
  expect(list.text).not.toContain("spare umbrella");
  expect((await request(loginPath)).json).toMatchObject({ kind: "login", username: "reader@library.example" });
  expect((await request(loginPath)).json).not.toHaveProperty("password");
  expect((await request(notePath)).json.note).toContain("spare umbrella");
  expect((await request(notePath + "/reveal", owner.token, "POST")).status).toBe(404);
  expect((await request(loginPath + "/reveal", owner.token, "POST")).json).toEqual({ password: "Maple-Sample-Only!" });
  expect((await request(root, other.token)).json.items).toEqual([]);
  for (const [path, method] of [[loginPath, "GET"], [loginPath + "/reveal", "POST"], [notePath, "DELETE"]]) {
    expect((await request(path, other.token, method)).status).toBe(404);
  }
  expect(JSON.stringify(await deps.db.query("SELECT * FROM vault_personal_samples"))).not.toContain("do-not-store");
  expect((await request(notePath, owner.token, "DELETE")).status).toBe(204);
  expect((await request(notePath)).status).toBe(404);
  expect((await request()).json.items).toHaveLength(1);
});
