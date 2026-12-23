import { describe, expect, test } from "bun:test";
import { canRotate } from "../src/services/rotation";
import { rotateDueSecrets } from "../src/services/secrets";
import { call, newProject, newUser, testDeps, type TestDeps } from "./helpers";
import { passwordUser } from "./passwords.test";

const setPhase = (deps: TestDeps, phase: string) => deps.db.exec(`UPDATE encryption_state SET phase = $1 WHERE id = 1`, [phase]);

const valuesOf = async (deps: TestDeps, token: string, envId: string) =>
  (await call(deps, `/environments/${envId}/secrets`, { token })).json as Record<string, string>;

describe("secret rotation", () => {
  test("detects local secrets and filters settings and known provider formats", () => {
    const opaque = "ab921c488904ef0bbf118ed60d755f93";
    expect(canRotate("APP_SECRET", "local")).toBe(true);
    expect(canRotate("MATERIAL", opaque)).toBe(true);
    for (const key of ["NEXT_PUBLIC_TOKEN", "CLIENT_ID", "APP_URL", "API_KEY_NAME", "FEATURE_ENABLED"]) {
      expect(canRotate(key, opaque)).toBe(false);
    }
    for (const value of ["", "false", "https://example.test", "sk_live_" + opaque, "ghp_" + opaque]) {
      expect(canRotate("API_KEY", value)).toBe(false);
    }
  });

  test("new schedules wait a full interval and ordinary settings are protected", async () => {
    const deps = await testDeps();
    const user = await newUser(deps);
    const { env } = await newProject(deps, user);
    const path = `/environments/${env.ID}/secrets`;
    const token = user.token;
    const snap = (await call(deps,path+"/snapshot",{token})).json;
    const body = {values:{PORT:"8080",APP_SECRET:"local"},expected_revision:snap.revision,rotate_keys:["APP_SECRET"]};
    expect((await call(deps,path+"/snapshot",{token,method:"PUT",body})).status).toBe(200);
    expect((await call(deps,path+"/APP_SECRET/rotation",{token})).json.enabled).toBe(true);
    expect((await rotateDueSecrets(deps)).rotated).toBe(0);
    expect((await call(deps,path+"/PORT/rotate",{token,method:"POST"})).status).toBe(400);
    expect((await call(deps,path+"/PORT/rotation",{token,method:"PUT",body:{enabled:true,interval_days:1}})).status).toBe(400);
  });
  test("bulk schedules are scoped, omit values and reflect individual settings", async () => {
    const deps = await testDeps();
    const user = await newUser(deps);
    const { env } = await newProject(deps, user);
    const path = `/environments/${env.ID}`;
    const token = user.token;
    await call(deps, path + "/secrets", { token, method: "PUT", body: { A_SECRET: "private", B: "other" } });
    await call(deps, path + "/secrets/A_SECRET/rotation", { token, method: "PUT", body: { enabled: true, interval_days: 7 } });
    const result = await call(deps, path + "/rotations", { token });
    await call(deps, path + "/secrets/A_SECRET/rotation", { token, method: "PUT", body: { enabled: false } });
    expect(result.status).toBe(200);
    expect(result.json).toHaveLength(2);
    expect(result.json).toContainEqual({ name: "A_SECRET", enabled: true, interval_days: 7, rotated_at: null });
    expect(result.text).not.toContain("private");
    expect((await call(deps, path + "/rotations", { token: (await newUser(deps)).token })).status).toBe(403);
  });

  test("manual rotate replaces the value, moves the revision and audits secret.rotate", async () => {
    const deps = await testDeps();
    const user = await newUser(deps);
    const { env } = await newProject(deps, user);
    const path = `/environments/${env.ID}/secrets`;
    await call(deps, path, { method: "PUT", token: user.token, body: { TOKEN: "old-value" } });
    const before = (await call(deps, `${path}/snapshot`, { token: user.token })).json.revision;

    const rotated = await call(deps, `${path}/TOKEN/rotate`, { method: "POST", token: user.token });
    expect(rotated.status).toBe(200);
    expect(rotated.json.revision).toBe(before + 1);

    const values = await valuesOf(deps, user.token, env.ID);
    expect(values.TOKEN).not.toBe("old-value");
    expect(values.TOKEN).toHaveLength(32);
    expect((await call(deps, `${path}/TOKEN/rotate`, { method: "POST", token: user.token })).json.revision).toBe(before + 2);

    const rows = await deps.db.query(`SELECT action FROM audit_events WHERE action = 'secret.rotate'`);
    expect(rows.length).toBe(2);
  });

  test("the rotation schedule defaults to off every 30 days, and toggles", async () => {
    const deps = await testDeps();
    const user = await newUser(deps);
    const { env } = await newProject(deps, user);
    const path = `/environments/${env.ID}/secrets/TOKEN/rotation`;
    await call(deps, `/environments/${env.ID}/secrets`, { method: "PUT", token: user.token, body: { TOKEN: "v" } });

    expect((await call(deps, path, { token: user.token })).json).toEqual({ enabled: false, interval_days: 30, rotated_at: null });

    const on = await call(deps, path, { method: "PUT", token: user.token, body: { enabled: true, interval_days: 7 } });
    expect(on.status).toBe(200);
    expect(on.json).toMatchObject({ enabled: true, interval_days: 7 });
    expect((await call(deps, path, { token: user.token })).json.enabled).toBe(true);

    const off = await call(deps, path, { method: "PUT", token: user.token, body: { enabled: false, interval_days: 7 } });
    expect(off.json.enabled).toBe(false);

    expect((await call(deps, path, { method: "PUT", token: user.token, body: { enabled: true, interval_days: 0 } })).status).toBe(400);
    expect((await call(deps, path, { method: "PUT", token: user.token, body: { enabled: true } })).status).toBe(400);
    expect((await call(deps, `/environments/${env.ID}/secrets/MISSING/rotation`, { token: user.token })).status).toBe(404);
    expect((await call(deps, `/environments/${env.ID}/secrets/MISSING/rotate`, { method: "POST", token: user.token })).status).toBe(404);
  });

  test("due secrets rotate through the cron path with a system actor", async () => {
    const deps = await testDeps();
    const user = await newUser(deps);
    const { env } = await newProject(deps, user);
    const path = `/environments/${env.ID}/secrets`;
    await call(deps, path, { method: "PUT", token: user.token, body: { DUE_KEY: "stale", FRESH_KEY: "new", OFF: "still" } });
    await call(deps, `${path}/DUE_KEY/rotation`, { method: "PUT", token: user.token, body: { enabled: true, interval_days: 30 } });
    await call(deps, `${path}/FRESH_KEY/rotation`, { method: "PUT", token: user.token, body: { enabled: true, interval_days: 30 } });
    // DUE_KEY last rotated 40 days ago, FRESH_KEY just now; OFF never opted in.
    await deps.db.exec(`UPDATE secrets SET rotate_started_at=NULL, rotated_at = now() - interval '40 days' WHERE environment_id = $1 AND key_name = 'DUE_KEY'`, [env.ID]);
    await deps.db.exec(`UPDATE secrets SET rotated_at = now() WHERE environment_id = $1 AND key_name = 'FRESH_KEY'`, [env.ID]);

    const auditsBefore = (await deps.db.query(`SELECT 1 FROM audit_events WHERE action = 'secret.rotate'`)).length;
    const result = await rotateDueSecrets(deps);
    expect(result).toEqual({ rotated: 1, skipped: 0 });

    const values = await valuesOf(deps, user.token, env.ID);
    expect(values.DUE_KEY).not.toBe("stale");
    expect(values.FRESH_KEY).toBe("new");
    expect(values.OFF).toBe("still");
    const rotatedAt = await deps.db.one(`SELECT rotated_at FROM secrets WHERE environment_id = $1 AND key_name = 'DUE_KEY'`, [env.ID]);
    expect(new Date(rotatedAt!.rotated_at as string | Date).getTime()).toBeGreaterThan(Date.now() - 60_000);

    const audit = await deps.db.query(`SELECT actor_id FROM audit_events WHERE action = 'secret.rotate' ORDER BY created_at`);
    expect(audit.length).toBe(auditsBefore + 1);
    expect(audit[audit.length - 1].actor_id).toBeNull();

    // Nothing left due: a second pass rotates nothing.
    expect(await rotateDueSecrets(deps)).toEqual({ rotated: 0, skipped: 0 });
  });

  test("rotate works on a dek scope, through the same write path", async () => {
    const deps = await testDeps();
    await setPhase(deps, "escrow");
    try {
      const user = await passwordUser(deps);
      const { env } = await newProject(deps, user);
      const path = `/environments/${env.ID}/secrets`;
      expect((await call(deps, path, { method: "PUT", token: user.token, body: { TOKEN: "old" } })).status).toBe(204);
      expect((await deps.db.one(`SELECT encryption FROM environments WHERE id = $1`, [env.ID]))?.encryption).toBe("dek");

      const rotated = await call(deps, `${path}/TOKEN/rotate`, { method: "POST", token: user.token });
      expect(rotated.status).toBe(200);
      const values = await valuesOf(deps, user.token, env.ID);
      expect(values.TOKEN).not.toBe("old");

      // The cron pass rotates a due dek secret through escrow with no caller.
      await call(deps, `${path}/TOKEN/rotation`, { method: "PUT", token: user.token, body: { enabled: true, interval_days: 30 } });
      await deps.db.exec(`UPDATE secrets SET rotate_started_at=NULL, rotated_at = now() - interval '40 days' WHERE environment_id = $1`, [env.ID]);
      expect(await rotateDueSecrets(deps)).toEqual({ rotated: 1, skipped: 0 });
      expect((await valuesOf(deps, user.token, env.ID)).TOKEN).not.toBe(values.TOKEN);
    } finally {
      await setPhase(deps, "master");
    }
  });

  test("strangers cannot rotate, and a read token cannot write", async () => {
    const deps = await testDeps();
    const owner = await newUser(deps);
    const stranger = await newUser(deps);
    const { project, env } = await newProject(deps, owner);
    const path = `/environments/${env.ID}/secrets`;
    await call(deps, path, { method: "PUT", token: owner.token, body: { TOKEN: "v" } });

    expect((await call(deps, `${path}/TOKEN/rotate`, { method: "POST", token: stranger.token })).status).toBe(403);
    expect((await call(deps, `${path}/TOKEN/rotation`, { method: "PUT", token: stranger.token, body: { enabled: true, interval_days: 7 } })).status).toBe(403);

    const created = await call(deps, `/projects/${project.ID}/environments/${env.ID}/service-tokens`, {
      method: "POST", token: owner.token, body: { name: "read" },
    });
    const readToken = created.json.Value as string;
    expect((await call(deps, `${path}/TOKEN/rotate`, { method: "POST", token: readToken })).status).toBe(403);

    const writer = await call(deps, `/projects/${project.ID}/environments/${env.ID}/service-tokens`, {
      method: "POST", token: owner.token, body: { name: "write", permission: "write" },
    });
    expect((await call(deps, `${path}/TOKEN/rotate`, { method: "POST", token: writer.json.Value })).status).toBe(200);
  });
});
