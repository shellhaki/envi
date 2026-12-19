import { expect, test } from "bun:test";
import { call, newUser, testDeps } from "./helpers";

test("agency activity lists only the owner's events and pages without repeats", async () => {
  const deps = await testDeps();
  const owner = await newUser(deps), stranger = await newUser(deps);
  const create = (path: string, body: object) => call(deps, path, { method: "POST", token: owner.token, body });
  const client = (await create("/vault/clients", { name: "Palm & Flour" })).json;
  const site = (await create(`/vault/clients/${client.id}/websites`, { name: "Bakery", domain: "palmandflour.example" })).json;
  await deps.db.exec(
    `INSERT INTO vault_activity (website_id, action, revision)
     SELECT $1, 'published', n FROM generate_series(1, 52) n`,
    [site.id],
  );

  const request = (token?: string, cursor = "") => call(deps, "/vault/activity" + cursor, { token });
  expect((await request()).status).toBe(401);
  expect((await request(stranger.token)).json).toEqual({ events: [], next_before: null });
  expect((await request(owner.token, "?before=9999999999999999999")).status).toBe(400);
  const first = await request(owner.token);
  expect(first.headers.get("cache-control")).toBe("no-store");
  expect(first.json.events).toHaveLength(50);
  expect(first.json.events[0]).toMatchObject({ website_name: "Bakery", client_name: "Palm & Flour", action: "published", revision: 52 });
  expect(Object.keys(first.json.events[0]).sort()).toEqual(
    ["id", "website_id", "website_name", "client_id", "client_name", "action", "contact_email", "login_label", "revision", "occurred_at"].sort(),
  );
  const next = await request(owner.token, "?before=" + first.json.next_before);
  expect(next.json.events.map((event: { revision: number }) => event.revision)).toEqual([2, 1]);
  expect(next.json.next_before).toBeNull();
});
