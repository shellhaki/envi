import { afterEach, describe, expect, test } from "bun:test";
import { aesCipher } from "../src/crypto";
import { concat, deriveKey, open } from "../src/envelope";
import { openUserKey, PURPOSE } from "../src/services/keys";
import { call, currentCli, newProject, newUser, testDeps, type TestDeps } from "./helpers";
import { passwordUser } from "./passwords.test";

const setPhase = (deps: TestDeps, phase: string) => deps.db.exec(`UPDATE encryption_state SET phase = $1 WHERE id = 1`, [phase]);
const b64url = (s: string) => Buffer.from(s, "base64url");
const b64 = (s: string) => Buffer.from(s, "base64");
const grant = (deps: TestDeps, userId: string, projectId: string, permission = "read") =>
  deps.db.exec(`INSERT INTO access_grants (subject_user_id, project_id, permission) VALUES ($1, $2, $3)`, [userId, projectId, permission]);

// dekEnv moves an environment to data keys with values in it, the way the escrow phase does.
async function dekEnv(deps: TestDeps) {
  await setPhase(deps, "escrow");
  const p = await passwordUser(deps);
  const { env } = await newProject(deps, p);
  expect((await call(deps, `/environments/${env.ID}/secrets`, { method: "PUT", token: p.token, body: { A: "one", B: "two" } })).status).toBe(204);
  return { p, env };
}

afterEach(async () => {
  const deps = await testDeps();
  await setPhase(deps, "master");
});

describe("client-snapshot", () => {
  test("a client decrypts its own snapshot locally, and the read is audited", async () => {
    const deps = await testDeps();
    const { p, env } = await dekEnv(deps);
    const snap = await call(deps, `/environments/${env.ID}/secrets/client-snapshot`, { headers: currentCli, token: p.token });
    expect(snap.status).toBe(200);
    // The exact names the CLI reads, in cli/internal/cli/secrets.go. A renamed field locks people out.
    expect(Object.keys(snap.json).sort()).toEqual(["envelope", "format", "key_version", "revision", "user_id", "values"]);
    expect(snap.json.format).toBe(1);
    expect(snap.json.revision).toBe(1);
    // Ciphertext on the wire, not values.
    expect(Object.values(snap.json.values as Record<string, string>).every((v) => v !== "one" && v !== "two")).toBe(true);

    const userKey = await openUserKey(deps.db, p.userId, b64url(p.kek));
    const dek = await open(userKey!, b64(snap.json.envelope), `envelope|environment|${env.ID}|${snap.json.key_version}`);
    const cipher = await aesCipher(dek, true);
    const plain: Record<string, string> = {};
    for (const [key, box] of Object.entries(snap.json.values as Record<string, string>)) {
      plain[key] = await cipher.open(b64(box), `secret|${env.ID}|${key}`);
    }
    expect(plain).toEqual({ A: "one", B: "two" });

    const audits = await deps.db.one(
      `SELECT count(*)::int AS n FROM audit_events WHERE action = 'secret.read' AND target_id = $1`, [env.ID],
    );
    expect(audits!.n).toBe(1);
  });

  test("a scope still on the server key answers 409", async () => {
    const deps = await testDeps();
    await setPhase(deps, "master");
    const p = await passwordUser(deps);
    const { env } = await newProject(deps, p);
    const snap = await call(deps, `/environments/${env.ID}/secrets/client-snapshot`, { headers: currentCli, token: p.token });
    expect(snap.status).toBe(409);
    expect(snap.json.code).toBe("dek_required");
  });

  test("a teammate with no envelope is told to open the environment once", async () => {
    const deps = await testDeps();
    const { env } = await dekEnv(deps);
    const outsider = await newUser(deps);
    const projectId = (await deps.db.one(`SELECT project_id FROM environments WHERE id = $1`, [env.ID]))!.project_id as string;
    await grant(deps, outsider.userId, projectId);
    const snap = await call(deps, `/environments/${env.ID}/secrets/client-snapshot`, { headers: currentCli, token: outsider.token });
    // While escrow exists the CLI falls back to a server-side read, which also gives them an envelope.
    expect(snap.status).toBe(409);
    expect(snap.json.code).toBe("dek_required");
    await setPhase(deps, "keys");
    const after = await call(deps, `/environments/${env.ID}/secrets/client-snapshot`, { headers: currentCli, token: outsider.token });
    expect(after.status).toBe(403);
    expect(after.json.code).toBe("key_required");
  });

  test("a service token keeps the server-side read", async () => {
    const deps = await testDeps();
    const user = await newUser(deps);
    const { project, env } = await newProject(deps, user, "svc");
    await call(deps, `/environments/${env.ID}/secrets`, { method: "PUT", token: user.token, body: { K: "v" } });
    const created = await call(deps, `/projects/${project.ID}/environments/${env.ID}/service-tokens`, {
      method: "POST", token: user.token, body: { name: "ci", permission: "read" },
    });
    expect(created.status).toBe(201);
    const snap = await call(deps, `/environments/${env.ID}/secrets/client-snapshot`, { headers: currentCli, token: created.json.Value });
    expect(snap.status).toBe(403);
  });
});

describe("device handoff for local clients", () => {
  test("client_crypto returns the sealed box and starts a keyless session", async () => {
    const deps = await testDeps();
    const p = await passwordUser(deps);
    const start = await call(deps, "/auth/device/code", { method: "POST" });
    const approve = await call(deps, "/auth/device/approve", { method: "POST", token: p.token, body: { user_code: start.json.user_code } });
    expect(approve.status).toBe(204);

    const done = await call(deps, "/auth/device/token", { method: "POST", headers: currentCli, body: { device_code: start.json.device_code, client_crypto: true } });
    expect(done.status).toBe(200);
    expect(done.json.user_id).toBe(p.userId);
    expect(typeof done.json.user_key_sealed).toBe("string");

    // The session carries no key: the box is the only way to open anything.
    const row = await deps.db.one(`SELECT user_key_by_access FROM sessions WHERE access_token_hash = $1`, [
      Buffer.from(await (await import("../src/crypto")).hashToken(done.json.access_token)),
    ]);
    expect(row!.user_key_by_access).toBeNull();

    // The CLI's side: derive the device key from the code it holds and open the box.
    const deviceKey = concat(deriveKey(start.json.device_code, PURPOSE.devicePostQuantum), deriveKey(start.json.device_code, PURPOSE.device));
    const userKey = await open(deviceKey, b64(done.json.user_key_sealed), `device|${p.userId}`);
    expect(Buffer.from(userKey).toString("hex")).toBe(
      Buffer.from((await openUserKey(deps.db, p.userId, b64url(p.kek)))!).toString("hex"),
    );
  });

  test("without the flag the server still opens the box into the session", async () => {
    const deps = await testDeps();
    const p = await passwordUser(deps);
    const start = await call(deps, "/auth/device/code", { method: "POST" });
    expect((await call(deps, "/auth/device/approve", { method: "POST", token: p.token, body: { user_code: start.json.user_code } })).status).toBe(204);
    const done = await call(deps, "/auth/device/token", { method: "POST", body: { device_code: start.json.device_code } });
    expect(done.status).toBe(200);
    expect(done.json.user_key_sealed).toBeUndefined();
    const row = await deps.db.one(`SELECT user_key_by_access FROM sessions WHERE access_token_hash = $1`, [
      Buffer.from(await (await import("../src/crypto")).hashToken(done.json.access_token)),
    ]);
    expect(row!.user_key_by_access).not.toBeNull();
  });
});
