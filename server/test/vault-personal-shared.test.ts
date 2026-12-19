import { expect, test } from "bun:test";
import { call, newUser, testDeps } from "./helpers";

test("Personal shared vaults need explicit grants and keep private samples separate", async () => {
  const deps = await testDeps();
  const owner = await newUser(deps), reader = await newUser(deps), editor = await newUser(deps);
  const root = "/vault/personal/shared", privatePath = "/vault/personal/items";
  const request = (token: string, path: string, method = "GET", body?: object) => call(deps, path, { token, method, body });
  const ownerToken = owner.token;
  const privateItem = (await request(ownerToken, privatePath, "POST", { sample_key: "library" })).json;
  const room = (await request(ownerToken, root, "POST", { name: "Household" })).json;
  const path = `${root}/${room.id}`;
  expect((await request(ownerToken, path)).json.items).toEqual([]);
  expect((await request(reader.token, path)).status).toBe(404);
  expect((await request(reader.token, root)).json).toEqual([]);

  async function invite(email: string, role: string) {
    expect((await request(ownerToken, path + "/invites", "POST", { email, role })).status).toBe(204);
    const message = deps.mailer.sent.findLast(message => message.to === email && message.subject.includes("shared vault"));
    expect(message?.text).toContain("vault=" + room.id);
    return message?.text.match(/enter code (\d{8})/)?.[1];
  }
  const readerCode = await invite(reader.email, "viewer");
  const editorCode = await invite(editor.email, "editor");
  expect((await request(reader.token, path)).json.invitation).toMatchObject({ email: reader.email, role: "viewer" });
  expect((await request(reader.token, path, "GET")).json).not.toHaveProperty("items");
  const accept = (token: string, code?: string) => request(token, path + "/accept", "POST", { code });
  expect((await accept(editor.token, readerCode)).status).toBe(400);
  expect((await accept(reader.token, readerCode)).status).toBe(204);
  expect((await accept(reader.token, readerCode)).status).toBe(400);
  expect((await accept(editor.token, editorCode)).status).toBe(204);
  const share = (token: string, id: string) => request(token, path + "/items", "POST", { private_item_id: id });
  expect((await share(reader.token, privateItem.id)).status).toBe(403);
  expect((await share(editor.token, privateItem.id)).status).toBe(404);
  expect((await request(editor.token, path + "/invites", "POST", { email: "stranger@example.com", role: "viewer" })).status).toBe(409);

  const added = await share(ownerToken, privateItem.id);
  expect(added.status).toBe(201);
  const sharedId = added.json.id;
  expect(sharedId).not.toBe(privateItem.id);
  const item = path + "/items/" + sharedId;
  expect((await request(reader.token, item)).json).not.toHaveProperty("password");
  expect((await request(reader.token, item + "/reveal", "POST")).json).toEqual({ password: "Maple-Sample-Only!" });
  expect((await request(reader.token, item, "DELETE")).status).toBe(403);
  expect((await request(editor.token, item, "DELETE")).status).toBe(204);
  expect((await request(ownerToken, privatePath + "/" + privateItem.id)).status).toBe(200);
  expect((await request(reader.token, privatePath + "/" + privateItem.id)).status).toBe(404);

  const editorItem = (await request(editor.token, privatePath, "POST", { sample_key: "house" })).json;
  const note = (await share(editor.token, editorItem.id)).json;
  expect((await request(reader.token, path + "/items/" + note.id)).json.note).toContain("spare umbrella");
  const other = (await request(ownerToken, root, "POST", { name: "Other" })).json;
  expect((await request(ownerToken, `${root}/${other.id}/items/${note.id}`)).status).toBe(404);
  const { people } = (await request(ownerToken, path)).json;
  const readerInvite = people.find((person: { email: string }) => person.email === reader.email);
  const revoke = path + "/invites/" + readerInvite.id;
  expect((await request(editor.token, revoke, "DELETE")).status).toBe(404);
  expect((await request(ownerToken, revoke, "DELETE")).status).toBe(204);
  expect((await request(reader.token, path + "/items/" + note.id)).status).toBe(404);
  expect((await request(reader.token, root)).json).toEqual([]);
  expect((await request(editor.token, path)).json.items).toHaveLength(1);
});

test("expired and undelivered Personal invitations cannot be accepted", async () => {
  const deps = await testDeps();
  const owner = await newUser(deps), guest = await newUser(deps);
  const root = "/vault/personal/shared";
  const { json: vault } = await call(deps, root, { method: "POST", token: owner.token, body: { name: "Weekend" } });
  const method = "POST";
  const invite = () => call(deps, `${root}/${vault.id}/invites`, { method, token: owner.token, body: { email: guest.email, role: "viewer" } });
  const accept = (code: string) => call(deps, `${root}/${vault.id}/accept`, { method, token: guest.token, body: { code } });
  expect((await invite()).status).toBe(204);
  const code = deps.mailer.sent.at(-1)?.text.match(/enter code (\d{8})/)?.[1] ?? "";
  const now = deps.now;
  deps.now = () => new Date(now().getTime() + 8 * 86400_000);
  expect((await accept(code)).status).toBe(400);

  const second = await newUser(deps);
  let undelivered = "";
  deps.mailer.send = async message => {
    undelivered = message.text.match(/enter code (\d{8})/)?.[1] ?? "";
    throw new Error("fixture failure");
  };
  expect((await call(deps, `${root}/${vault.id}/invites`, { method, token: owner.token, body: { email: second.email, role: "viewer" } })).status).toBe(503);
  expect((await call(deps, `${root}/${vault.id}/accept`, { method, token: second.token, body: { code: undelivered } })).status).toBe(400);
});
