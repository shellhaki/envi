import { expect, test } from "bun:test";
import { call, newUser, testDeps } from "./helpers";

test("Business group and direct grants isolate company-owned samples and separate access management", async () => {
  const deps = await testDeps();
  const owner = await newUser(deps), viewer = await newUser(deps), editor = await newUser(deps);
  const manager = await newUser(deps), outsider = await newUser(deps);
  const root = "/vault/business/companies";
  const ownerCall = (path: string, method = "GET", body?: object) => call(deps, path, { method, token: owner.token, body });
  const otherCall = (token: string, path: string, method = "GET", body?: object) => call(deps, path, { method, token, body });
  const company = (await ownerCall(root, "POST", { name: "Northwind" })).json;
  const path = `${root}/${company.id}`;
  expect((await call(deps, root)).status).toBe(401);
  expect((await otherCall(outsider.token, path)).status).toBe(404);
  for (const person of [viewer, editor, manager]) {
    expect((await ownerCall(path + "/invites", "POST", { email: person.email })).status).toBe(204);
    const code = deps.mailer.sent.at(-1)?.text.match(/enter code (\d{8})/)?.[1];
    expect((await otherCall(person.token, path + "/invites/accept", "POST", { code })).status).toBe(204);
  }
  const team = (await ownerCall(path + "/groups", "POST", { name: "Operations" })).json;
  const companyVault = (await ownerCall(path + "/vaults", "POST", { name: "Ops vault" })).json;
  const vault = `${path}/vaults/${companyVault.id}`;
  const groupMembership = `${path}/groups/${team.id}/people/${viewer.userId}`;
  expect((await ownerCall(groupMembership, "PUT")).status).toBe(204);
  expect((await ownerCall(groupMembership, "PUT")).status).toBe(204);
  expect((await ownerCall(`${path}/groups/${team.id}/people/${outsider.userId}`, "PUT")).status).toBe(404);
  expect((await otherCall(viewer.token, vault)).status).toBe(404);

  const grant = (principal: "group" | "person", id: string, permission: string) =>
    ownerCall(vault + "/grants", "POST", { principal, id, permission });
  expect((await grant("group", team.id, "view")).status).toBe(204);
  expect((await grant("person", editor.userId, "edit")).status).toBe(204);
  expect((await grant("person", editor.userId, "edit")).status).toBe(204);
  expect((await grant("person", manager.userId, "manage")).status).toBe(204);
  const created = await ownerCall(vault + "/items", "POST", { sample_key: "supplier" });
  expect(created.status).toBe(201);
  const item = vault + "/items/" + created.json.id;

  const read = await otherCall(viewer.token, vault);
  expect(read.json).toMatchObject({ view: true, edit: false, manage: false, items: [{ title: "Supplier portal" }], grants: [] });
  expect(read.headers.get("cache-control")).toBe("no-store");
  expect(read.text).not.toContain("Fictional-Supplier-Only!");
  expect((await otherCall(viewer.token, item)).json).not.toHaveProperty("password");
  expect((await otherCall(viewer.token, item + "/reveal", "POST")).json.password).toBe("Fictional-Supplier-Only!");
  expect((await otherCall(viewer.token, vault + "/items", "POST", { sample_key: "close" })).status).toBe(403);
  expect((await otherCall(viewer.token, item, "DELETE")).status).toBe(403);

  const edited = await otherCall(editor.token, vault + "/items", "POST", { sample_key: "close" });
  expect(edited.status).toBe(201);
  expect((await otherCall(editor.token, vault + "/items/" + edited.json.id, "DELETE")).status).toBe(204);
  expect((await otherCall(editor.token, path + "/invites", "POST", { email: outsider.email })).status).toBe(403);

  const managed = await otherCall(manager.token, vault);
  expect(managed.json).toMatchObject({ view: false, edit: false, manage: true, items: [] });
  expect(managed.json.grants).toHaveLength(3);
  expect((await otherCall(manager.token, item, "GET")).status).toBe(403);
  expect((await otherCall(manager.token, item + "/reveal", "POST")).status).toBe(403);
  expect((await otherCall(manager.token, vault + "/grants", "POST", { principal: "person", id: manager.userId, permission: "view" })).status).toBe(403);
  const manageGrant = managed.json.grants.find((g: { permission: string }) => g.permission === "manage");
  expect((await otherCall(manager.token, vault + "/grants/" + manageGrant.id, "DELETE")).status).toBe(404);
  const viewGrant = managed.json.grants.find((g: { permission: string }) => g.permission === "view");
  expect((await otherCall(manager.token, vault + "/grants/" + viewGrant.id, "DELETE")).status).toBe(204);
  expect((await otherCall(viewer.token, item)).status).toBe(404);

  const anotherCompany = (await otherCall(outsider.token, root, "POST", { name: "Other company" })).json;
  const anotherPath = `${root}/${anotherCompany.id}`;
  expect((await otherCall(outsider.token, anotherPath + "/vaults/" + companyVault.id)).status).toBe(404);
  const foreignGroup = (await otherCall(outsider.token, anotherPath + "/groups", "POST", { name: "External" })).json;
  expect((await grant("group", foreignGroup.id, "view")).status).toBe(404);

  expect((await ownerCall(path + "/people/" + editor.userId, "DELETE")).status).toBe(204);
  expect((await otherCall(editor.token, item)).status).toBe(404);
  expect((await ownerCall(item)).json.title).toBe("Supplier portal");
  expect((await ownerCall("/vault/personal/items")).json.items).toEqual([]);
  expect((await grant("group", team.id, "view")).status).toBe(204);
  expect((await ownerCall(groupMembership, "DELETE")).status).toBe(204);
  expect((await ownerCall(groupMembership, "DELETE")).status).toBe(404);
  expect((await ownerCall(groupMembership, "PUT")).status).toBe(204);
  expect((await otherCall(manager.token, path + "/activity")).status).toBe(403);
  const audit = await ownerCall(path + "/activity");
  expect(audit.json.events.map((event: { action: string }) => event.action)).toEqual([
    "group_joined", "group_left", "access_granted", "offboarded", "access_revoked", "login_reveal",
    "access_granted", "access_granted", "access_granted", "group_joined", "group_created",
    "invite_accepted", "invite_sent", "invite_accepted", "invite_sent", "invite_accepted", "invite_sent",
  ]);
  expect(audit.json.events[4]).toMatchObject({
    actor_email: manager.email, group_name: "Operations", vault_name: "Ops vault", permission: "view",
  });
  expect(audit.json.events[5]).toMatchObject({
    actor_email: viewer.email, vault_name: "Ops vault", item_title: "Supplier portal",
  });
  expect(audit.text).not.toContain("Fictional-Supplier-Only!");
  expect(JSON.stringify(await deps.db.query("SELECT * FROM vault_business_activity"))).not.toContain("Fictional-Supplier-Only!");
  const otherActivity = await otherCall(outsider.token, anotherPath + "/activity");
  expect(otherActivity.json.events).toHaveLength(1);
  expect(otherActivity.json.events[0].group_name).toBe("External");
  await deps.db.exec("DELETE FROM users WHERE id = $1", [owner.userId]);
  expect((await otherCall(viewer.token, path)).json.owner).toBe(false);
  expect((await otherCall(viewer.token, item)).json.title).toBe("Supplier portal");
});

test("Business invitations require the matching account and fresh email code; offboarding cuts both access paths", async () => {
  const deps = await testDeps();
  const owner = await newUser(deps), employee = await newUser(deps), stranger = await newUser(deps);
  const root = "/vault/business/companies";
  const request = (token: string, path: string, method = "GET", body?: object) => call(deps, path, { token, method, body });
  const own = (path: string, method = "GET", body?: object) => request(owner.token, path, method, body);
  const company = (await own(root, "POST", { name: "Sample company" })).json;
  const path = `${root}/${company.id}`;
  const issue = () => own(path + "/invites", "POST", { email: employee.email });
  const claim = (token: string, code: string) => request(token, path + "/invites/accept", "POST", { code });
  const codeFromMail = () => deps.mailer.sent.at(-1)?.text.match(/enter code (\d{8})/)?.[1] ?? "";
  const pending = () => own(path).then(result =>
    result.json.invitations.find((invite: { email: string }) => invite.email === employee.email),
  );

  expect((await own(path + "/people", "POST", { email: employee.email })).status).toBe(404);
  const send = deps.mailer.send;
  deps.mailer.send = async () => { throw new Error("Fictional mail outage"); };
  try {
    expect((await own(path + "/invites", "POST", { email: stranger.email })).status).toBe(503);
    expect((await own(path + "/activity")).json.events).toEqual([]);
  } finally {
    deps.mailer.send = send;
  }
  expect((await issue()).status).toBe(204);
  const code = codeFromMail();
  expect(deps.mailer.sent.at(-1)?.text).toContain(`company=${company.id}&section=invite`);
  expect((await request(employee.token, path)).status).toBe(404);
  expect((await request(employee.token, path + "/invitation")).json.name).toBe("Sample company");
  expect((await request(stranger.token, path + "/invitation")).status).toBe(404);
  expect((await claim(stranger.token, code)).status).toBe(400);
  expect((await claim(employee.token, code === "00000000" ? "11111111" : "00000000")).status).toBe(400);
  const inviteId = (await pending()).id;
  expect((await request(stranger.token, path + "/invites/" + inviteId, "DELETE")).status).toBe(404);
  expect((await own(path + "/invites/" + inviteId, "DELETE")).status).toBe(204);
  expect((await claim(employee.token, code)).status).toBe(400);

  // Let the resend limiter expire without waiting on a real clock.
  await deps.redis.del(`rl:business:invite:send:${owner.userId}:${company.id}:${employee.email}`);
  expect((await issue()).status).toBe(204);
  const fresh = codeFromMail();
  expect((await pending()).id).not.toBe(inviteId);
  await deps.db.exec("UPDATE vault_business_invitations SET expires_at = now() - interval '1 second' WHERE company_id = $1", [company.id]);
  expect((await claim(employee.token, fresh)).status).toBe(400);
  await deps.redis.del(`rl:business:invite:send:${owner.userId}:${company.id}:${employee.email}`);
  expect((await issue()).status).toBe(204);
  const accepted = codeFromMail();
  const attempts = await Promise.all([claim(employee.token, accepted), claim(employee.token, accepted)]);
  expect(attempts.map(result => result.status).sort()).toEqual([204, 400]);
  expect(await pending()).toBeUndefined();
  expect((await request(employee.token, path)).json.vaults).toEqual([]);

  const group = (await own(path + "/groups", "POST", { name: "Operations" })).json;
  const groupMember = `${path}/groups/${group.id}/people/${employee.userId}`;
  expect((await own(groupMember, "PUT")).status).toBe(204);
  const groupVault = (await own(path + "/vaults", "POST", { name: "Operations" })).json;
  const directVault = (await own(path + "/vaults", "POST", { name: "Finance" })).json;
  const groupPath = `${path}/vaults/${groupVault.id}`, directPath = `${path}/vaults/${directVault.id}`;
  expect((await own(groupPath + "/grants", "POST", { principal: "group", id: group.id, permission: "view" })).status).toBe(204);
  expect((await own(directPath + "/grants", "POST", { principal: "person", id: employee.userId, permission: "edit" })).status).toBe(204);
  const login = (await own(groupPath + "/items", "POST", { sample_key: "supplier" })).json;
  expect((await request(employee.token, groupPath + "/items/" + login.id + "/reveal", "POST")).status).toBe(200);
  expect((await request(employee.token, directPath + "/items", "POST", { sample_key: "close" })).status).toBe(201);

  expect((await own(path + "/people/" + employee.userId, "DELETE")).status).toBe(204);
  expect((await request(employee.token, path)).status).toBe(404);
  expect((await request(employee.token, groupPath + "/items/" + login.id + "/reveal", "POST")).status).toBe(404);
  expect((await request(employee.token, directPath + "/items", "POST", { sample_key: "onboarding" })).status).toBe(404);
  expect((await request(employee.token, "/vault/personal/items")).status).toBe(200);
  expect((await request(employee.token, "/vault/clients")).status).toBe(200);
  expect((await claim(employee.token, accepted)).status).toBe(400);
  expect((await own(groupPath)).json.items).toHaveLength(1);
  expect((await own(directPath)).json.grants).toEqual([]);
  expect((await own(path)).json.groups[0].members).toEqual([]);

  await deps.redis.del(`rl:business:invite:send:${owner.userId}:${company.id}:${employee.email}`);
  expect((await issue()).status).toBe(204);
  const rejoin = codeFromMail();
  expect((await claim(employee.token, rejoin)).status).toBe(204);
  expect((await request(employee.token, path)).json.vaults).toEqual([]);
  expect((await request(employee.token, groupPath)).status).toBe(404);
  const audit = await own(path + "/activity");
  expect(audit.json.events.map((event: { action: string }) => event.action)).toEqual([
    "invite_accepted", "invite_sent", "offboarded", "login_reveal", "access_granted", "access_granted",
    "group_joined", "group_created", "invite_accepted", "invite_sent", "invite_sent", "invite_canceled", "invite_sent",
  ]);
  expect(audit.json.events[0]).toMatchObject({ actor_email: employee.email, contact_email: employee.email });
  expect(audit.json.events[2]).toMatchObject({ actor_email: owner.email, contact_email: employee.email });
  expect(audit.json.events[11]).toMatchObject({ actor_email: owner.email, contact_email: employee.email });
  for (const inviteCode of [rejoin, code, fresh, accepted]) expect(audit.text).not.toContain(inviteCode);
});
