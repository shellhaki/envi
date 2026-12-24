import { expect, test } from "bun:test";
import { call, newUser, testDeps } from "./helpers";
import { startSession } from "../src/services/sessions";

test("agency clients and websites persist and are private to the signed-in owner", async () => {
  const deps = await testDeps();
  const owner = await newUser(deps);
  const other = await newUser(deps);
  const path = "/vault/clients";
  expect((await call(deps, path)).status).toBe(401);
  const limited = await startSession(deps.db, owner.userId, { permission: "read" });
  expect((await call(deps, path, { token: limited.access })).status).toBe(403);
  const client = await call(deps, path, {
    token: owner.token, method: "POST", body: { name: "Palm & Flour", contact_email: "owner@palmandflour.example" },
  });
  expect(client.status).toBe(201);
  const websites = `${path}/${client.json.id}/websites`;
  const website = {
    name: "Bakery", domain: "PalmAndFlour.example", live_url: "https://palmandflour.example/",
    renewal_date: "2027-09-18", support_email: "support@fieldwork.example",
  };
  const add = (token: string, body = website) => call(deps, websites, { token, method: "POST", body });
  expect((await add(other.token)).status).toBe(404);
  expect((await add(owner.token, { ...website, live_url: "javascript:alert(1)" })).status).toBe(400);
  expect((await add(owner.token, { ...website, renewal_date: "2027-02-30" })).status).toBe(400);
  expect((await add(owner.token)).status).toBe(201);
  expect((await add(owner.token)).status).toBe(409);
  const list = await call(deps, path, { token: owner.token });
  expect(list.status).toBe(200);
  expect(list.headers.get("cache-control")).toBe("no-store");
  expect(list.json).toMatchObject([{ id: client.json.id, sites: [{ domain: "palmandflour.example", renewal_date: "2027-09-18" }] }]);
  expect((await call(deps, path, { token: other.token })).json).toEqual([]);
});

test("website edits stay private until the exact saved revision is published", async () => {
  const deps = await testDeps();
  const owner = await newUser(deps);
  const other = await newUser(deps);
  const request = (path: string, method = "GET", body?: object, token = owner.token) =>
    call(deps, path, { token, method, body });
  const { json: client } = await request("/vault/clients", "POST", {
    name: "Palm & Flour", contact_email: "private@palmandflour.example",
  });
  const fields = { name: "Bakery", domain: "palmandflour.example", support_email: "old@fieldwork.example" };
  const { json: created } = await request(`/vault/clients/${client.id}/websites`, "POST", fields);
  const path = `/vault/websites/${created.id}`;
  const detail = () => request(path);
  const publish = (revision: number) => request(path + "/publish", "POST", { revision });
  const edit = (revision: number) => request(path, "PUT", { ...fields, support_email: "new@fieldwork.example", revision });

  expect((await detail()).json).toMatchObject({ revision: 1, publication: null });
  for (const [suffix, method, body] of [
    ["", "GET", undefined], ["", "PUT", { ...fields, revision: 1 }], ["/publish", "POST", { revision: 1 }],
  ] as const) {
    expect((await request(path + suffix, method, body, other.token)).status).toBe(404);
  }
  const first = await publish(1);
  expect(first.status).toBe(200);
  expect(first.json.publication).toMatchObject({
    revision: 1, snapshot: { client_name: "Palm & Flour", support_email: "old@fieldwork.example" },
  });
  expect(first.json.publication.snapshot).not.toHaveProperty("contact_email");

  const edits = await Promise.all([edit(1), edit(1)]);
  expect(edits.map(response => response.status).sort()).toEqual([200, 409]);
  expect((await publish(1)).status).toBe(409);
  const unchanged = (await detail()).json;
  expect(unchanged).toMatchObject({ revision: 2, support_email: "new@fieldwork.example" });
  expect(unchanged.publication).toEqual(first.json.publication);

  const second = await publish(2);
  expect(second.json.publication).toMatchObject({ revision: 2, snapshot: { support_email: "new@fieldwork.example" } });
  expect((await publish(2)).json.publication).toEqual(second.json.publication);
  expect((await detail()).json.publication).toEqual(second.json.publication);
});

test("a forwarded portal link requires the current invitation and a single-use code", async () => {
  const deps = await testDeps();
  const owner = await newUser(deps);
  const other = await newUser(deps);
  const request = (path: string, method = "GET", body?: object, token?: string) =>
    call(deps, path, { token, method, body });
  const { json: client } = await request("/vault/clients", "POST", { name: "Palm & Flour", contact_email: "private@example.com" }, owner.token);
  const websiteBody = { name: "Bakery", domain: "palmandflour.example", support_email: "old@fieldwork.example" };
  const { json: website } = await request(`/vault/clients/${client.id}/websites`, "POST", websiteBody, owner.token);
  const site = `/vault/websites/${website.id}`, portal = `/vault/portals/${website.id}`;
  const invites = site + "/invites", email = "client@palmandflour.example";
  const sendInvite = () => request(invites, "POST", { email }, owner.token);
  expect((await sendInvite()).status).toBe(404);
  await request(site + "/publish", "POST", { revision: 1 }, owner.token);
  expect((await request(invites, "POST", { email }, other.token)).status).toBe(404);
  const invite = await sendInvite();
  expect(invite.status).toBe(201);
  expect(deps.mailer.sent.at(-1)?.text).toContain(`https://cloud.envisecrets.com/portal/${website.id}`);
  expect(deps.mailer.sent.at(-1)?.text).not.toContain("old@fieldwork.example");
  expect((await request(portal)).status).toBe(401);
  expect((await request(portal, "GET", undefined, owner.token)).status).toBe(401);
  const sentBeforeForward = deps.mailer.sent.length;
  expect((await request(portal + "/code", "POST", { email: "stranger@example.com" })).json.challenge).toHaveLength(64);
  expect(deps.mailer.sent).toHaveLength(sentBeforeForward);
  const challenge = () => request(portal + "/code", "POST", { email });
  const readCode = () => deps.mailer.sent.at(-1)?.text.match(/\b\d{6}\b/)?.[0] ?? "";
  const first = (await challenge()).json.challenge;
  await deps.settle();
  const code = readCode();
  const wrong = code === "000000" ? "111111" : "000000";
  const verify = (challenge: string, code: string, path = portal) => request(path + "/verify", "POST", { challenge, code });
  expect((await verify(first, wrong)).status).toBe(400);
  expect((await verify(first, code, "/vault/portals/167aa598-5ad2-4194-8d8f-951fa68c395c")).status).toBe(400);
  const attempts = await Promise.all([verify(first, code), verify(first, code)]);
  expect(attempts.map(result => result.status).sort()).toEqual([200, 400]);
  const token = attempts.find(result => result.status === 200)!.json.token;
  const detail = await request(portal, "GET", undefined, token);
  expect(detail.json.snapshot).toMatchObject({ client_name: "Palm & Flour", support_email: "old@fieldwork.example" });
  expect(detail.text).not.toContain("private@example.com");
  expect(detail.headers.get("cache-control")).toBe("no-store");
  // Same verified browser gets the published version even after editing the draft.
  expect((await request(site, "PUT", { ...websiteBody, support_email: "draft@fieldwork.example", revision: 1 }, owner.token)).status).toBe(200);
  expect((await request(portal, "GET", undefined, token)).json).toEqual(detail.json);
  await request(site + "/publish", "POST", { revision: 2 }, owner.token);
  expect((await request(portal, "GET", undefined, token)).json.snapshot.support_email).toBe("draft@fieldwork.example");
  const pending = (await challenge()).json.challenge;
  await deps.settle();
  const pendingCode = readCode();
  expect((await request(invites + "/" + invite.json.id, "DELETE", undefined, other.token)).status).toBe(404);
  expect((await request(invites + "/" + invite.json.id, "DELETE", undefined, owner.token)).status).toBe(204);
  expect((await sendInvite()).status).toBe(201);
  expect((await verify(pending, pendingCode)).status).toBe(400);
  expect((await request(portal, "GET", undefined, token)).status).toBe(401);

  const fresh = (await challenge()).json.challenge;
  await deps.settle();
  const freshToken = (await verify(fresh, readCode())).json.token;
  expect((await request(portal, "GET", undefined, freshToken)).status).toBe(200);
  expect((await request("/vault/portals/167aa598-5ad2-4194-8d8f-951fa68c395c", "GET", undefined, freshToken)).status).toBe(401);
  const beforeExpiry = deps.now;
  deps.now = () => new Date(beforeExpiry().getTime() + 8 * 86400 * 1000);
  expect((await request(portal, "GET", undefined, freshToken)).status).toBe(401);
});


async function sampleLoginFixture() {
  const deps = await testDeps();
  const owner = await newUser(deps);
  const stranger = await newUser(deps);
  const request = (path: string, method = "GET", body?: object, token?: string) =>
    call(deps, path, { token, method, body });
  const ownerRequest = (path: string, method = "GET", body?: object) => request(path, method, body, owner.token);
  const { json: client } = await ownerRequest("/vault/clients", "POST", { name: "Palm & Flour" });
  const { json: site } = await ownerRequest(`/vault/clients/${client.id}/websites`, "POST", { name: "Bakery", domain: "palmandflour.example" });
  const staff = `/vault/websites/${site.id}`, portal = `/vault/portals/${site.id}`;
  expect((await ownerRequest(staff + "/publish", "POST", { revision: 1 })).status).toBe(200);
  const invite = async (email: string) => {
    const { json } = await ownerRequest(staff + "/invites", "POST", { email });
    expect(json.email).toBe(email);
    return json.id as string;
  };
  const inboxCode = (email: string, subject: string) =>
    deps.mailer.sent.findLast(message => message.to === email && message.subject === subject)?.text.match(/\b\d{6}\b/)?.[0] ?? "";
  const signIn = async (email: string) => {
    const { json: { challenge } } = await request(portal + "/code", "POST", { email });
    await deps.settle();
    const response = await request(portal + "/verify", "POST", { challenge, code: inboxCode(email, "Your Envi Vault verification code") });
    expect(response.status).toBe(200);
    return response.json.token as string;
  };
  return { deps, request, ownerRequest, staff, portal, invite, signIn, inboxCode, stranger };
}

test("publishing does not share sample logins and each grant names one contact", async () => {
  const { staff, portal, request, ownerRequest, invite, signIn, stranger } = await sampleLoginFixture();
  const firstEmail = "owner@palmandflour.example", secondEmail = "editor@palmandflour.example";
  const firstInvite = await invite(firstEmail);
  await invite(secondEmail);
  const first = await signIn(firstEmail), second = await signIn(secondEmail);
  const { json: login } = await ownerRequest(staff + "/logins", "POST", { label: "Sample editor", password: "Ignored" });
  expect(login).toMatchObject({ label: "Sample editor", username: "admin@sample.example", shared_with: [] });
  expect(login).not.toHaveProperty("password");
  expect((await ownerRequest(staff + "/publish", "POST", { revision: 1 })).status).toBe(200);
  expect((await request(portal, "GET", undefined, first)).json.logins).toEqual([]);
  expect((await request(portal + `/logins/${login.id}/code`, "POST", { purpose: "reveal" }, first)).status).toBe(403);

  const grant = staff + `/logins/${login.id}/shares`;
  expect((await request(grant, "POST", { invite_id: firstInvite }, stranger.token)).status).toBe(404);
  expect((await ownerRequest(grant, "POST", { invite_id: firstInvite })).status).toBe(204);
  const visible = (await request(portal, "GET", undefined, first)).json;
  expect(visible.logins).toEqual([{ id: login.id, label: "Sample editor", username: "admin@sample.example" }]);
  expect(visible.snapshot).not.toHaveProperty("logins");
  expect((await request(portal, "GET", undefined, second)).json.logins).toEqual([]);
});

test("fresh codes are bound to a login, action, live session and current grant", async () => {
  const { deps, staff, portal, request, ownerRequest, invite, signIn, inboxCode, stranger } = await sampleLoginFixture();
  const email = "client@palmandflour.example", contact = await invite(email);
  const token = await signIn(email), otherBrowser = await signIn(email);
  const { json: first } = await ownerRequest(staff + "/logins", "POST", { label: "Sample editor" });
  const { json: second } = await ownerRequest(staff + "/logins", "POST", { label: "Sample hosting" });
  const grant = staff + `/logins/${first.id}/shares`;
  expect((await ownerRequest(grant, "POST", { invite_id: contact })).status).toBe(204);
  const path = (id = first.id) => portal + `/logins/${id}`;
  const confirm = (challenge: string, code: string, purpose = "reveal", session = token, id = first.id) =>
    request(path(id) + "/confirm", "POST", { challenge, code, purpose }, session);
  const issue = async (purpose: "reveal" | "copy") => {
    const result = await request(path() + "/code", "POST", { purpose }, token);
    expect(result.status).toBe(200);
    expect(result.json).not.toHaveProperty("password");
    return { challenge: result.json.challenge as string, code: inboxCode(email, "Confirm shared login access in Envi Vault") };
  };
  const reveal = await issue("reveal");
  expect((await confirm(reveal.challenge, reveal.code, "copy")).status).toBe(400);
  expect((await confirm(reveal.challenge, reveal.code, "reveal", otherBrowser)).status).toBe(400);
  // A matching challenge must never leak a different login's value.
  expect((await confirm(reveal.challenge, reveal.code, "reveal", token, second.id)).status).toBe(400);
  const next = await issue("reveal");
  const parallel = await Promise.all([confirm(next.challenge, next.code), confirm(next.challenge, next.code)]);
  expect(parallel.map(result => result.status).sort()).toEqual([200, 400]);
  expect(parallel.find(result => result.status === 200)?.json).toEqual({ password: "Envi-Sample-Only!" });

  const copy = await issue("copy");
  expect((await confirm(copy.challenge, copy.code, "copy")).status).toBe(200);
  const expired = await issue("reveal");
  const expiryKey = `vault:login-confirm:${await (await import("../src/crypto")).sha256Hex(expired.challenge)}`;
  await deps.redis.del(expiryKey);
  expect((await confirm(expired.challenge, expired.code)).status).toBe(400);

  const pending = await issue("reveal");
  expect((await ownerRequest(grant + "/" + contact, "DELETE")).status).toBe(204);
  expect((await request(portal, "GET", undefined, token)).json.logins).toEqual([]);
  expect((await ownerRequest(grant, "POST", { invite_id: contact })).status).toBe(204);
  expect((await confirm(pending.challenge, pending.code)).status).toBe(400);

  // A repeated share or publish is a no-op. An email provider failure is
  // not reported as a sent invitation, and a client cannot read activity.
  expect((await ownerRequest(grant, "POST", { invite_id: contact })).status).toBe(204);
  expect((await ownerRequest(staff + "/publish", "POST", { revision: 1 })).status).toBe(200);
  deps.mailer.send = async () => { throw new Error("fixture email failure"); };
  expect((await ownerRequest(staff + "/invites", "POST", { email: "undelivered@example.com" })).status).toBe(503);
  expect((await ownerRequest(staff + "/invites/" + contact, "DELETE")).status).toBe(204);
  expect((await request("/vault/activity", "GET", undefined, token)).status).toBe(401);
  expect((await request("/vault/activity", "GET", undefined, stranger.token)).json.events).toEqual([]);
  const { json: activity, text } = await ownerRequest("/vault/activity");
  expect(activity.events.map((event: { action: string }) => event.action)).toEqual([
    "invite_revoked", "login_shared", "login_unshared", "login_copy", "login_reveal",
    "login_shared", "invite_sent", "published",
  ]);
  expect(activity.events[3]).toMatchObject({ contact_email: email, login_label: "Sample editor", website_name: "Bakery" });
  expect(text).not.toContain("Envi-Sample-Only!");
  expect(text).not.toContain("undelivered@example.com");
  expect(text).not.toContain(pending.challenge);
  const stored = await deps.db.query("SELECT * FROM vault_activity WHERE website_id = $1", [activity.events[0].website_id]);
  expect(Object.keys(stored[0]!).sort()).toEqual(
    ["id", "website_id", "action", "contact_email", "login_id", "revision", "occurred_at"].sort(),
  );
});
