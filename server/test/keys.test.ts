import { afterEach, describe, expect, test } from "bun:test";
import { derivePasswordKeys, run } from "../scripts/reencrypt";
import { makeCipher } from "../src/crypto";
import { call, ENCRYPTION_KEY, newProject, newUser, testDeps, type TestDeps } from "./helpers";
import { passwordUser, signIn } from "./passwords.test";

const setPhase = (deps: TestDeps, phase: string) => deps.db.exec(`UPDATE encryption_state SET phase = $1 WHERE id = 1`, [phase]);
const encryptionOf = async (deps: TestDeps, envId: string) => (await deps.db.one(`SELECT encryption FROM environments WHERE id = $1`, [envId]))!.encryption;
const grant = (deps: TestDeps, userId: string, projectId: string, permission = "read") =>
  deps.db.exec(`INSERT INTO access_grants (subject_user_id, project_id, permission) VALUES ($1, $2, $3)`, [userId, projectId, permission]);
// cutoverFor drops the escrow copies of one environment and moves the phase on, as cutover does.
async function cutoverFor(deps: TestDeps, envId: string) {
  await deps.db.exec(`DELETE FROM key_envelopes WHERE environment_id = $1 AND user_id IS NULL AND api_token_id IS NULL`, [envId]);
  await setPhase(deps, "keys");
}
const put = (deps: TestDeps, token: string, envId: string, values: Record<string, string>) =>
  call(deps, `/environments/${envId}/secrets`, { method: "PUT", token, body: values });
const get = (deps: TestDeps, token: string, envId: string) => call(deps, `/environments/${envId}/secrets`, { token });

afterEach(async () => {
  const deps = await testDeps();
  await setPhase(deps, "master");
});

describe("data keys", () => {
  test("before the move, nothing changes: values use the server key", async () => {
    const deps = await testDeps();
    const p = await passwordUser(deps);
    const { env } = await newProject(deps, p);
    expect((await put(deps, p.token, env.ID, { A: "1" })).status).toBe(204);
    expect(await encryptionOf(deps, env.ID)).toBe("master");
    expect((await get(deps, p.token, env.ID)).json).toEqual({ A: "1" });
  });

  test("after the move starts, an empty environment's first write gives it a data key", async () => {
    const deps = await testDeps();
    await setPhase(deps, "escrow");
    const p = await passwordUser(deps);
    const { env } = await newProject(deps, p);
    expect((await put(deps, p.token, env.ID, { A: "one", B: "two" })).status).toBe(204);
    expect(await encryptionOf(deps, env.ID)).toBe("dek");
    expect((await get(deps, p.token, env.ID)).json).toEqual({ A: "one", B: "two" });
    // The server key alone no longer opens the stored values.
    const row = await deps.db.one(`SELECT v.ciphertext FROM secret_versions v JOIN secrets s ON s.current_version_id = v.id WHERE s.environment_id = $1 LIMIT 1`, [env.ID]);
    expect((await makeCipher(ENCRYPTION_KEY)).open(row!.ciphertext)).rejects.toThrow();
    const recipients = await deps.db.query(`SELECT user_id FROM key_envelopes WHERE environment_id = $1`, [env.ID]);
    expect(recipients.map((r) => r.user_id).sort()).toEqual([null, p.userId].sort());
  });

  test("after cutover, only a session holding the key opens values", async () => {
    const deps = await testDeps();
    await setPhase(deps, "escrow");
    const p = await passwordUser(deps);
    const { env } = await newProject(deps, p);
    await put(deps, p.token, env.ID, { A: "1" });
    const emailOnly = await newUser(deps);
    await grant(deps, emailOnly.userId, env.ProjectID);
    // While escrow lasts, a session without a key still reads.
    expect((await get(deps, emailOnly.token, env.ID)).json).toEqual({ A: "1" });

    await cutoverFor(deps, env.ID);
    const refused = await get(deps, emailOnly.token, env.ID);
    expect(refused.status).toBe(403);
    expect(refused.json.code).toBe("key_required");
    expect((await get(deps, p.token, env.ID)).json).toEqual({ A: "1" });
  });

  test("a teammate is sealed the key when someone with it opens the environment", async () => {
    const deps = await testDeps();
    await setPhase(deps, "escrow");
    const owner = await passwordUser(deps);
    const { env } = await newProject(deps, owner);
    await put(deps, owner.token, env.ID, { A: "1" });
    await cutoverFor(deps, env.ID);
    const mate = await passwordUser(deps);
    await grant(deps, mate.userId, env.ProjectID);
    expect((await get(deps, mate.token, env.ID)).json.code).toBe("key_required");
    await get(deps, owner.token, env.ID);
    await deps.settle();
    expect((await get(deps, mate.token, env.ID)).json).toEqual({ A: "1" });

    // Access taken away: their envelope goes the next time the key is shared.
    await deps.db.exec(`DELETE FROM access_grants WHERE subject_user_id = $1`, [mate.userId]);
    await deps.redis.del(`keys:shared:${env.ID}:1`);
    await get(deps, owner.token, env.ID);
    await deps.settle();
    expect(await deps.db.one(`SELECT 1 FROM key_envelopes WHERE environment_id = $1 AND user_id = $2`, [env.ID, mate.userId])).toBeUndefined();
  });

  test("refreshing keeps the key; signing out drops it", async () => {
    const deps = await testDeps();
    await setPhase(deps, "escrow");
    const p = await passwordUser(deps);
    const { env } = await newProject(deps, p);
    await put(deps, p.token, env.ID, { A: "1" });
    await cutoverFor(deps, env.ID);
    const refreshed = await call(deps, "/auth/refresh", { method: "POST", body: { refresh_token: p.refresh } });
    expect((await get(deps, refreshed.json.access_token, env.ID)).json).toEqual({ A: "1" });
    await call(deps, "/auth/logout", { method: "POST", body: { refresh_token: refreshed.json.refresh_token } });
    const row = await deps.db.one(`SELECT user_key_by_access, user_key_by_refresh FROM sessions WHERE user_key_by_access IS NULL AND user_id = $1 AND revoked_at IS NOT NULL LIMIT 1`, [p.userId]);
    expect(row).toBeDefined();
  });

  test("service tokens, API keys and the CLI's browser sign-in carry their own way in", async () => {
    const deps = await testDeps();
    await setPhase(deps, "escrow");
    const p = await passwordUser(deps);
    const { env } = await newProject(deps, p);
    await put(deps, p.token, env.ID, { A: "1" });
    const service = await call(deps, `/projects/${env.ProjectID}/environments/${env.ID}/service-tokens`, { method: "POST", token: p.token, body: { name: "ci", permission: "write" } });
    expect(service.status).toBe(201);
    expect(service.json.TokenID).toBeUndefined();
    const apiKey = await call(deps, "/me/api-keys", { method: "POST", token: p.token, body: { name: "laptop", permission: "read" } });
    const device = await call(deps, "/auth/device/code", { method: "POST" });
    await call(deps, "/auth/device/approve", { method: "POST", token: p.token, body: { user_code: device.json.user_code } });
    await cutoverFor(deps, env.ID);

    expect((await get(deps, service.json.Value, env.ID)).json).toEqual({ A: "1" });
    expect((await put(deps, service.json.Value, env.ID, { B: "2" })).status).toBe(204);
    const fromKey = await call(deps, "/auth/api-key", { method: "POST", body: { key: apiKey.json.secret } });
    expect((await get(deps, fromKey.json.access_token, env.ID)).json).toEqual({ A: "1", B: "2" });
    const cli = await call(deps, "/auth/device/token", { method: "POST", body: { device_code: device.json.device_code } });
    expect((await get(deps, cli.json.access_token, env.ID)).json).toEqual({ A: "1", B: "2" });
  });

  test("a token from before the move gets its key on first use, while escrow lasts", async () => {
    const deps = await testDeps();
    const owner = await newUser(deps);
    const { env } = await newProject(deps, owner);
    await put(deps, owner.token, env.ID, { A: "1" });
    const service = await call(deps, `/projects/${env.ProjectID}/environments/${env.ID}/service-tokens`, { method: "POST", token: owner.token, body: { name: "ci", permission: "read" } });
    const unused = await call(deps, `/projects/${env.ProjectID}/environments/${env.ID}/service-tokens`, { method: "POST", token: owner.token, body: { name: "old", permission: "read" } });
    expect((await run(deps, { only: env.ID, log: () => {} })).ok).toBe(true);
    expect((await get(deps, service.json.Value, env.ID)).json).toEqual({ A: "1" });
    await cutoverFor(deps, env.ID);
    expect((await get(deps, service.json.Value, env.ID)).json).toEqual({ A: "1" });
    expect((await get(deps, unused.json.Value, env.ID)).json.code).toBe("key_required");
  });

  test("a value copied onto another name doesn't open", async () => {
    const deps = await testDeps();
    await setPhase(deps, "escrow");
    const p = await passwordUser(deps);
    const { env } = await newProject(deps, p);
    await put(deps, p.token, env.ID, { A: "1", B: "2" });
    await deps.db.exec(
      `UPDATE secret_versions SET ciphertext = (SELECT v.ciphertext FROM secret_versions v JOIN secrets s ON s.current_version_id = v.id WHERE s.environment_id = $1 AND s.key_name = 'A')
        WHERE id = (SELECT current_version_id FROM secrets WHERE environment_id = $1 AND key_name = 'B')`,
      [env.ID],
    );
    expect((await get(deps, p.token, env.ID)).status).toBe(500);
    // Gone again, so the script's verify (below) doesn't trip over it.
    await deps.db.exec(`DELETE FROM environments WHERE id = $1`, [env.ID]);
  });

  test("the key-value store moves too", async () => {
    const deps = await testDeps();
    await setPhase(deps, "escrow");
    const p = await passwordUser(deps);
    const { project } = await newProject(deps, p);
    expect((await call(deps, "/kv", { method: "PUT", token: p.token, body: { project: project.Name, key: "k", value: "v" } })).status).toBe(200);
    expect((await deps.db.one(`SELECT kv_encryption FROM projects WHERE id = $1`, [project.ID]))!.kv_encryption).toBe("dek");
    expect((await call(deps, `/kv?project=${project.Name}`, { token: p.token })).json.values).toEqual({ k: "v" });
  });
});

describe("the re-encryption script", () => {
  test("derives the same keys as the CLI and the web", async () => {
    const keys = await derivePasswordKeys("correct horse battery staple ñ", new TextEncoder().encode("0123456789abcdef"), { memory: 65536, passes: 3, parallelism: 1 });
    expect(Buffer.from(keys.authKey).toString("base64url")).toBe("lOkAZq37f4FJKcGv-EVRSTSt0yRw1sNxidUcRO3HGB0");
    expect(Buffer.from(keys.kek).toString("base64url")).toBe("R7XbQRfR_N_bDM10uyR7oSVMR5XGsC5o1pJE-nKd_g8");
  });

  test("moves every version, gives people default passwords and links, and checks out", async () => {
    const deps = await testDeps();
    const owner = await newUser(deps);
    const mate = await newUser(deps);
    const { project, env } = await newProject(deps, owner);
    await grant(deps, mate.userId, project.ID);
    await put(deps, owner.token, env.ID, { A: "first" });
    await put(deps, owner.token, env.ID, { A: "second", B: "b" });
    await call(deps, "/kv", { method: "PUT", token: owner.token, body: { project: project.Name, key: "k", value: "v" } });
    const lines: string[] = [];

    const dry = await run(deps, { only: env.ID, dryRun: true, log: (l) => lines.push(l) });
    expect(dry.counts["environment values moved"]).toBe(3);
    expect(await encryptionOf(deps, env.ID)).toBe("master");
    expect(deps.mailer.sent.filter((m) => m.subject === "Your Envi password")).toHaveLength(0);

    const real = await run(deps, { only: env.ID, log: (l) => lines.push(l) });
    expect(real.counts).toMatchObject({ "people given a default password": 2, "environment values moved": 3, "project values moved": 1, "emails sent": 2 });
    expect(await encryptionOf(deps, env.ID)).toBe("dek");
    // Output is counts and short ids: no values, keys or links.
    expect(lines.join("\n")).not.toMatch(/first|second|set-password|#/);
    // The owner's old session ended; the link's default password becomes theirs to rotate with.
    expect((await get(deps, owner.token, env.ID)).status).toBe(401);
    const mail = deps.mailer.sent.findLast((m) => m.to === owner.email && m.subject === "Your Envi password")!;
    const token = mail.text.match(/set-password#([0-9a-f]{64})\s/)![1];
    const opened = await call(deps, "/auth/password-setup", { method: "POST", body: { token } });
    expect(opened.json.email).toBe(owner.email);
    const row = (await deps.db.one(`SELECT password_salt, kdf_memory, kdf_passes, kdf_parallelism FROM users WHERE id = $1`, [owner.userId]))!;
    const old = await derivePasswordKeys(opened.json.password, new Uint8Array(row.password_salt), {
      memory: row.kdf_memory, passes: row.kdf_passes, parallelism: row.kdf_parallelism,
    });
    const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");
    // No password step at sign-in: the emailed code signs in, and the default rotates with itself as current.
    const first = await signIn(deps, owner.email);
    expect(first.status).toBe(200);
    const authKey = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
    const kek = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
    const salt = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url");
    const set = await call(deps, "/me/password", {
      method: "POST", token: first.json.access_token,
      body: {
        salt, kdf_memory: 65536, kdf_passes: 3, kdf_parallelism: 1, auth_key: authKey, kek,
        current_auth_key: b64(old.authKey), current_kek: b64(old.kek),
      },
    });
    expect(set.status).toBe(200);
    await cutoverFor(deps, env.ID);
    // The rotation reply carries a session holding the key, which still opens the values past cutover.
    expect((await get(deps, set.json.access_token, env.ID)).json).toEqual({ A: "second", B: "b" });

    await setPhase(deps, "escrow");
    const verified = await run(deps, { verify: true, log: () => {} });
    expect(verified.ok).toBe(true);
    // A second run finds nothing left to do here.
    const again = await run(deps, { only: env.ID, log: () => {} });
    expect(again.counts["environments already moved"]).toBe(1);
  }, 30_000);

  test("--resend gives a lost first email a new link, and the new key pair still opens the values", async () => {
    const deps = await testDeps();
    const owner = await newUser(deps);
    const { env } = await newProject(deps, owner);
    await put(deps, owner.token, env.ID, { A: "1" });
    await setPhase(deps, "master");
    await run(deps, { only: env.ID, log: () => {} });
    const resent = await run(deps, { resend: true, log: () => {} });
    expect(resent.counts["emails sent"]).toBeGreaterThanOrEqual(1);
    const mail = deps.mailer.sent.findLast((m) => m.to === owner.email)!;
    const token = mail.text.match(/set-password#([0-9a-f]{64})\s/)![1];
    const opened = await call(deps, "/auth/password-setup", { method: "POST", body: { token } });
    const row = (await deps.db.one(`SELECT password_salt, kdf_memory, kdf_passes, kdf_parallelism FROM users WHERE id = $1`, [owner.userId]))!;
    const keys = await derivePasswordKeys(opened.json.password, new Uint8Array(row.password_salt), {
      memory: row.kdf_memory, passes: row.kdf_passes, parallelism: row.kdf_parallelism,
    });
    const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");
    const session = await signIn(deps, owner.email);
    expect(session.status).toBe(200);
    // Rotating with the default as the current password gives a session holding the new key pair.
    const set = await call(deps, "/me/password", {
      method: "POST", token: session.json.access_token,
      body: {
        salt: b64(crypto.getRandomValues(new Uint8Array(16))), kdf_memory: 65536, kdf_passes: 3, kdf_parallelism: 1,
        auth_key: b64(crypto.getRandomValues(new Uint8Array(32))), kek: b64(crypto.getRandomValues(new Uint8Array(32))),
        current_auth_key: b64(keys.authKey), current_kek: b64(keys.kek),
      },
    });
    expect(set.status).toBe(200);
    expect((await get(deps, set.json.access_token, env.ID)).json).toEqual({ A: "1" });
    await setPhase(deps, "keys");
    await expect(run(deps, { resend: true, log: () => {} })).rejects.toThrow("after cutover");
    await setPhase(deps, "escrow");
  }, 30_000);

  test("cutover refuses while values still use the server key", async () => {
    const deps = await testDeps();
    const owner = await newUser(deps);
    const { env } = await newProject(deps, owner);
    await put(deps, owner.token, env.ID, { A: "1" });
    const ready = { ...deps, config: { ...deps.config, fileKeySecret: "f".repeat(32) } };
    await run(ready, { fileKeys: true, log: () => {} });
    await expect(run(ready, { cutover: true, log: () => {} })).rejects.toThrow(/still use the server key/);
  });
});
