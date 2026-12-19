import { expect, test } from "bun:test";
import { call, newUser, testDeps } from "./helpers";

test("Business activity pages over fixed metadata visible only to the company owner", async () => {
  const deps = await testDeps();
  const owner = await newUser(deps), employee = await newUser(deps), outsider = await newUser(deps);
  const root = "/vault/business/companies";
  const company = (await call(deps, root, { method: "POST", token: owner.token, body: { name: "Sample" } })).json;
  const path = `${root}/${company.id}/activity`;
  await deps.db.exec("INSERT INTO vault_business_people (company_id,user_id) VALUES ($1,$2)", [company.id, employee.userId]);
  await deps.db.exec(
    `INSERT INTO vault_business_activity (company_id, actor_id, action, contact_email)
     SELECT $1, $2, 'invite_sent', 'employee' || n || '@example.com' FROM generate_series(1, 52) AS n`,
    [company.id, owner.userId],
  );
  expect((await call(deps, path)).status).toBe(401);
  expect((await call(deps, path, { token: employee.token })).status).toBe(403);
  expect((await call(deps, path, { token: outsider.token })).status).toBe(404);
  expect((await call(deps, path + "?before=9223372036854775808", { token: owner.token })).status).toBe(400);
  const page = await call(deps, path, { token: owner.token });
  expect(page.headers.get("cache-control")).toBe("no-store");
  expect(page.json.events).toHaveLength(50);
  expect(page.json.events[0]).toMatchObject({ action: "invite_sent", actor_email: owner.email, contact_email: "employee52@example.com" });
  expect(Object.keys(page.json.events[0]).sort()).toEqual(
    ["id", "action", "occurred_at", "actor_email", "contact_email", "group_name", "vault_name", "vault_id", "permission", "item_title"].sort(),
  );
  const older = await call(deps, path + "?before=" + page.json.next_before, { token: owner.token });
  expect(older.json.events.map((event: { contact_email: string }) => event.contact_email)).toEqual(["employee2@example.com", "employee1@example.com"]);
  expect(older.json.next_before).toBeNull();
});
