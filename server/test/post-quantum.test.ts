import { afterEach, describe, expect, test } from "bun:test";
import { ml_kem768_x25519 as xwing } from "@noble/post-quantum/hybrid.js";
import { readFileSync } from "node:fs";
import { parseArgs, run } from "../scripts/post-quantum";
import { run as reencrypt } from "../scripts/reencrypt";
import { aesCipher } from "../src/crypto";
import { concat, deriveKey, isPostQuantumBox, isPostQuantumKey, newKeyPair, open, publicKeyOf, randomBytes, seal, unwrap } from "../src/envelope";
import { openUserKey, openWithRecoveryKey, PURPOSE } from "../src/services/keys";
import { mappingBound, vercelCipher, vercelSettings } from "../src/services/vercel";
import { call, currentCli, newProject, testDeps, type TestDeps } from "./helpers";
import { passwordUser, signIn, totpFor } from "./passwords.test";

const vectors = JSON.parse(readFileSync(new URL("xwing-vectors.json", import.meta.url), "utf8")) as Record<string, string>;
const hex = (s: string) => new Uint8Array(Buffer.from(s, "hex"));
const quiet = { log: () => {} };
const text = new TextEncoder();

const setState = (deps: TestDeps, phase: string, postQuantum: boolean) =>
  deps.db.exec(`UPDATE encryption_state SET phase = $1, post_quantum = $2 WHERE id = 1`, [phase, postQuantum]);
const put = (deps: TestDeps, token: string, envId: string, values: Record<string, string>) =>
  call(deps, `/environments/${envId}/secrets`, { method: "PUT", token, body: values });
const get = async (deps: TestDeps, token: string, envId: string) => (await call(deps, `/environments/${envId}/secrets`, { token })).json;
const keysOf = async (deps: TestDeps, userId: string) => (await deps.db.one(`SELECT * FROM user_keys WHERE user_id = $1`, [userId]))!;
const envRow = async (deps: TestDeps, id: string) => (await deps.db.one(`SELECT * FROM environments WHERE id = $1`, [id]))!;
const envelopes = (deps: TestDeps, envId: string) =>
  deps.db.query(`SELECT * FROM key_envelopes WHERE environment_id = $1 ORDER BY user_id NULLS FIRST`, [envId]);
const mine = async (deps: TestDeps, envId: string, userId: string) => (await envelopes(deps, envId)).find((e) => e.user_id === userId);

// before makes an account and an environment as they are today: X25519 keys, values under a data key.
async function before(deps: TestDeps, values: Record<string, string> = { A: "one", B: "two" }) {
  await setState(deps, "escrow", false);
  const p = await passwordUser(deps);
  const { project, env } = await newProject(deps, p);
  expect((await put(deps, p.token, env.ID, values)).status).toBe(204);
  return { p, project, env };
}

afterEach(async () => setState(await testDeps(), "master", true));

describe("X-Wing boxes", () => {
  test("the library matches the published test vector", () => {
    const pair = xwing.keygen(hex(vectors.seed));
    expect(Buffer.from(pair.publicKey).toString("hex")).toBe(vectors.publicKey);
    expect(Buffer.from(xwing.decapsulate(hex(vectors.ciphertext), pair.secretKey)).toString("hex")).toBe(vectors.sharedSecret);
  });

  test("a box opens only with its own key and purpose", async () => {
    const mine = newKeyPair(true), other = newKeyPair(true);
    const box = await seal(mine.publicKey, text.encode("hello"), "for|me");
    expect(isPostQuantumBox(box)).toBe(true);
    expect(new TextDecoder().decode(await open(mine.privateKey, box, "for|me"))).toBe("hello");
    await expect(open(other.privateKey, box, "for|me")).rejects.toThrow();
    await expect(open(mine.privateKey, box, "for|you")).rejects.toThrow();
    for (const at of [0, 8, 8 + 1088, box.length - 1]) {
      const broken = new Uint8Array(box);
      broken[at] ^= 1;
      await expect(open(mine.privateKey, broken, "for|me")).rejects.toThrow();
    }
  });

  test("a post-quantum key still opens boxes sealed to the X25519 key it carries", async () => {
    const old = newKeyPair();
    const box = await seal(old.publicKey, text.encode("older"), "x");
    expect(new TextDecoder().decode(await open(concat(randomBytes(32), old.privateKey), box, "x"))).toBe("older");
  });

  test("a box written by the CLI opens here", async () => {
    expect(new TextDecoder().decode(await open(hex(vectors.goPrivateKey), hex(vectors.goBox), "test|box"))).toBe("from go");
  });
});

describe("moving people", () => {
  test("nothing changes until the switch is on", async () => {
    const deps = await testDeps();
    const { p, env } = await before(deps);
    expect(await get(deps, p.token, env.ID)).toEqual({ A: "one", B: "two" });
    expect((await keysOf(deps, p.userId)).public_key.length).toBe(32);
    expect((await envRow(deps, env.ID)).pq_key_version).toBe(0);
  });

  test("the next request makes a new key, and every older way in still works", async () => {
    const deps = await testDeps();
    const { p, env } = await before(deps);
    const apiKey = (await call(deps, "/me/api-keys", { method: "POST", token: p.token, body: { name: "ci", permission: "read" } })).json.secret as string;
    const oldKey = (await openUserKey(deps.db, p.userId, Buffer.from(p.kek, "base64url")))!;
    expect(oldKey.length).toBe(32);
    await setState(deps, "escrow", true);

    expect(await get(deps, p.token, env.ID)).toEqual({ A: "one", B: "two" });
    const row = await keysOf(deps, p.userId);
    expect(isPostQuantumKey(row.public_key)).toBe(true);
    const current = await unwrap(deriveKey(oldKey, PURPOSE.previous), row.private_by_previous, `user-key|${p.userId}|previous`);
    expect(publicKeyOf(current)).toEqual(new Uint8Array(row.public_key));

    // The session goes on, before and after a refresh.
    const refreshed = await call(deps, "/auth/refresh", { method: "POST", body: { refresh_token: p.refresh } });
    expect(refreshed.status).toBe(200);
    expect(await get(deps, refreshed.json.access_token, env.ID)).toEqual({ A: "one", B: "two" });
    // The password and the recovery key open the new key, and using the password rewraps it.
    expect(await openUserKey(deps.db, p.userId, Buffer.from(p.kek, "base64url"))).toEqual(current);
    expect((await unwrap(Buffer.from(p.kek, "base64url"), (await keysOf(deps, p.userId)).private_by_password, `user-key|${p.userId}|password`)).length).toBe(64);
    expect(await openWithRecoveryKey(deps.db, p.userId, p.recoveryKey)).toEqual(current);
    // So does the API key.
    const exchanged = await call(deps, "/auth/api-key", { method: "POST", body: { key: apiKey } });
    expect(exchanged.status).toBe(200);
    expect(await get(deps, exchanged.json.access_token, env.ID)).toEqual({ A: "one", B: "two" });
  });

  test("two requests at once agree on one new key", async () => {
    const deps = await testDeps();
    const { p, env } = await before(deps);
    await setState(deps, "escrow", true);
    const reads = await Promise.all(Array.from({ length: 8 }, () => get(deps, p.token, env.ID)));
    for (const values of reads) expect(values).toEqual({ A: "one", B: "two" });
    const first = Buffer.from((await keysOf(deps, p.userId)).public_key).toString("hex");
    await get(deps, p.token, env.ID);
    expect(Buffer.from((await keysOf(deps, p.userId)).public_key).toString("hex")).toBe(first);
  });

  test("the two-step sign-in secret moves with the key, and codes still work", async () => {
    const deps = await testDeps();
    const { p, env } = await before(deps);
    const { next } = await totpFor(deps, p.token);
    await setState(deps, "escrow", true);
    expect(await get(deps, p.token, env.ID)).toEqual({ A: "one", B: "two" });
    const row = await deps.db.one(`SELECT totp_sealed FROM users WHERE id = $1`, [p.userId]);
    expect(isPostQuantumBox(row!.totp_sealed)).toBe(true);
    expect((await signIn(deps, p.email, next)).status).toBe(200);
  });

  test("a new person starts on X-Wing, and so does what is sealed to them", async () => {
    const deps = await testDeps();
    await setState(deps, "escrow", true);
    const p = await passwordUser(deps);
    const { env } = await newProject(deps, p);
    await put(deps, p.token, env.ID, { A: "1" });
    expect(isPostQuantumKey((await keysOf(deps, p.userId)).public_key)).toBe(true);
    expect(isPostQuantumBox((await mine(deps, env.ID, p.userId))!.sealed)).toBe(true);
    const row = await envRow(deps, env.ID);
    expect(row.pq_key_version).toBe(row.key_version);
  });
});

describe("the CLI", () => {
  const device = async (deps: TestDeps, token: string, headers: Record<string, string>) => {
    const start = (await call(deps, "/auth/device/code", { method: "POST" })).json;
    expect((await call(deps, "/auth/device/approve", { method: "POST", token, body: { user_code: start.user_code } })).status).toBe(204);
    const done = await call(deps, "/auth/device/token", { method: "POST", headers, body: { device_code: start.device_code, client_crypto: true } });
    expect(done.status).toBe(200);
    return { code: start.device_code as string, ...done.json };
  };

  test("a current CLI gets its key in an X-Wing box and opens a snapshot with it", async () => {
    const deps = await testDeps();
    const { p, env } = await before(deps);
    await setState(deps, "escrow", true);
    await run(deps, { only: env.ID, ...quiet });
    await get(deps, p.token, env.ID);
    const done = await device(deps, p.token, currentCli);
    const box = Buffer.from(done.user_key_sealed, "base64");
    expect(isPostQuantumBox(box)).toBe(true);
    const userKey = await open(concat(deriveKey(done.code, PURPOSE.devicePostQuantum), deriveKey(done.code, PURPOSE.device)), box, `device|${p.userId}`);
    const snap = (await call(deps, `/environments/${env.ID}/secrets/client-snapshot`, { token: done.access_token, headers: currentCli })).json;
    const dek = await open(userKey, Buffer.from(snap.envelope, "base64"), `envelope|environment|${env.ID}|${snap.key_version}`);
    expect(await (await aesCipher(dek, true)).open(Buffer.from(snap.values.A, "base64"), `secret|${env.ID}|A`)).toBe("one");
  });

  test("a CLI that cached the X25519 key gets what it needs to move on", async () => {
    const deps = await testDeps();
    const { p, env } = await before(deps);
    const cached = (await openUserKey(deps.db, p.userId, Buffer.from(p.kek, "base64url")))!;
    await setState(deps, "escrow", true);
    await run(deps, { only: env.ID, ...quiet });
    await get(deps, p.token, env.ID);
    const snap = (await call(deps, `/environments/${env.ID}/secrets/client-snapshot`, { token: p.token, headers: currentCli })).json;
    const userKey = await unwrap(deriveKey(cached, PURPOSE.previous), Buffer.from(snap.previous_key, "base64"), `user-key|${snap.user_id}|previous`);
    expect((await open(userKey, Buffer.from(snap.envelope, "base64"), `envelope|environment|${env.ID}|${snap.key_version}`)).length).toBe(32);
  });

  test("an older CLI is sent to the server-side read, which still answers", async () => {
    const deps = await testDeps();
    const { p, env } = await before(deps);
    await setState(deps, "escrow", true);
    await run(deps, { only: env.ID, ...quiet });
    await get(deps, p.token, env.ID);
    const done = await device(deps, p.token, {});
    expect(done.user_key_sealed).toBeUndefined();
    const snap = await call(deps, `/environments/${env.ID}/secrets/client-snapshot`, { token: done.access_token });
    expect(snap.json.code).toBe("dek_required");
    expect(await get(deps, done.access_token, env.ID)).toEqual({ A: "one", B: "two" });
  });
});

describe("scripts/post-quantum.ts", () => {
  test("replaces the data key, keeps every value and version, and drops X25519 boxes", async () => {
    const deps = await testDeps();
    const { p, project, env } = await before(deps, { A: "first" });
    await put(deps, p.token, env.ID, { A: "second" });
    const mate = await passwordUser(deps);
    await deps.db.exec(`INSERT INTO access_grants (subject_user_id, project_id, permission) VALUES ($1, $2, 'read')`, [mate.userId, project.ID]);
    expect(await get(deps, mate.token, env.ID)).toEqual({ A: "second" });
    const token = (await call(deps, `/projects/${project.ID}/environments/${env.ID}/service-tokens`, { method: "POST", token: p.token, body: { name: "ci", permission: "read" } })).json.Value as string;
    expect(await get(deps, token, env.ID)).toEqual({ A: "second" });
    const was = await envRow(deps, env.ID);
    const ciphertexts = await deps.db.query(`SELECT v.ciphertext FROM secret_versions v JOIN secrets s ON s.id = v.secret_id WHERE s.environment_id = $1`, [env.ID]);
    expect(ciphertexts.length).toBe(2);
    const oldDek = await open((await openUserKey(deps.db, p.userId, Buffer.from(p.kek, "base64url")))!, (await mine(deps, env.ID, p.userId))!.sealed, `envelope|environment|${env.ID}|${was.key_version}`);

    await run(deps, { start: true, ...quiet });
    await get(deps, p.token, env.ID); // This person moves before the run, the other one after it.
    const done = await run(deps, { only: env.ID, ...quiet });
    expect(done.ok).toBe(true);
    expect(done.counts).toMatchObject({ "environments given a new data key": 1, "values encrypted again": 2, "envelopes sealed to people": 1 });

    const now = await envRow(deps, env.ID);
    expect(now.key_version).toBe(was.key_version + 1);
    expect(now.pq_key_version).toBe(now.key_version);
    for (const e of await envelopes(deps, env.ID)) {
      expect(e.key_version).toBe(now.key_version);
      if (e.user_id) expect(isPostQuantumBox(e.sealed)).toBe(true);
    }
    // The old data key, which an old copy of the database may give away one day, opens nothing here now.
    const oldCipher = await aesCipher(oldDek, true);
    for (const row of await deps.db.query(`SELECT v.ciphertext FROM secret_versions v JOIN secrets s ON s.id = v.secret_id WHERE s.environment_id = $1`, [env.ID])) {
      await expect(oldCipher.open(row.ciphertext, `secret|${env.ID}|A`)).rejects.toThrow();
    }
    expect((await run(deps, { verify: true, only: env.ID, ...quiet })).counts["values opened"]).toBe(2);

    // Everyone reads and writes as before, and gets an X-Wing envelope on the way.
    expect(await get(deps, p.token, env.ID)).toEqual({ A: "second" });
    expect(await get(deps, mate.token, env.ID)).toEqual({ A: "second" });
    expect(await get(deps, token, env.ID)).toEqual({ A: "second" });
    expect((await put(deps, p.token, env.ID, { A: "third" })).status).toBe(204);
    expect(await get(deps, mate.token, env.ID)).toEqual({ A: "third" });
    expect(isPostQuantumBox((await mine(deps, env.ID, mate.userId))!.sealed)).toBe(true);
    expect((await envRow(deps, env.ID)).pq_key_version).toBe(now.key_version);

    // A second run has nothing left to do.
    expect((await run(deps, { only: env.ID, ...quiet })).counts["environments with nothing to do"]).toBe(1);
  });

  test("the key-value store moves too", async () => {
    const deps = await testDeps();
    const { p, project } = await before(deps);
    expect((await call(deps, "/kv", { method: "PUT", token: p.token, body: { project: project.Name, key: "k", value: "kept" } })).status).toBe(200);
    const before_ = await deps.db.one(`SELECT kv_key_version AS v FROM projects WHERE id = $1`, [project.ID]);
    await setState(deps, "escrow", true);
    await run(deps, quiet); // Other tests leave scopes without escrow behind, so only this one is checked.
    const after = await deps.db.one(`SELECT kv_key_version AS v, kv_pq_key_version AS pq FROM projects WHERE id = $1`, [project.ID]);
    expect(after).toEqual({ v: before_!.v + 1, pq: before_!.v + 1 });
    expect((await call(deps, `/kv?project=${project.Name}`, { token: p.token })).json.values).toEqual({ k: "kept" });
  });

  test("a dry run changes nothing", async () => {
    const deps = await testDeps();
    const { p, env } = await before(deps);
    const was = JSON.stringify([await envRow(deps, env.ID), await envelopes(deps, env.ID)]);
    const done = await run(deps, { dryRun: true, only: env.ID, ...quiet });
    expect(done.counts["values encrypted again"]).toBe(2);
    expect(JSON.stringify([await envRow(deps, env.ID), await envelopes(deps, env.ID)])).toBe(was);
    expect((await deps.db.one(`SELECT post_quantum FROM encryption_state`))!.post_quantum).toBe(false);
    expect(await get(deps, p.token, env.ID)).toEqual({ A: "one", B: "two" });
  });

  test("a value that doesn't open stops that environment untouched and leaves the others to finish", async () => {
    const deps = await testDeps();
    const { env } = await before(deps);
    const { p, env: good } = await before(deps, { OK: "fine" });
    await deps.db.exec(`UPDATE secret_versions SET ciphertext = set_byte(ciphertext, 20, get_byte(ciphertext, 20) # 1)
      WHERE id = (SELECT current_version_id FROM secrets WHERE environment_id = $1 AND key_name = 'A')`, [env.ID]);
    const was = JSON.stringify([await envRow(deps, env.ID), await envelopes(deps, env.ID)]);
    await setState(deps, "escrow", true);
    const lines: string[] = [];
    const done = await run(deps, { log: (line) => void lines.push(line) });
    expect(done.ok).toBe(false);
    expect(lines.some((line) => line.includes(env.ID) && line.includes("doesn't open"))).toBe(true);
    expect(JSON.stringify([await envRow(deps, env.ID), await envelopes(deps, env.ID)])).toBe(was);
    expect(await get(deps, p.token, good.ID)).toEqual({ OK: "fine" });
    expect((await envRow(deps, good.ID)).pq_key_version).toBe((await envRow(deps, good.ID)).key_version);
    await deps.db.exec(`DELETE FROM environments WHERE id = $1`, [env.ID]);
  });

  test("agents keep working, and a second run finishes the ones that were on X25519", async () => {
    const deps = await testDeps();
    const { p, env } = await before(deps, { GH: "marker" });
    const admin = async (action: string, data: object) =>
      (await call(deps, "/agents", { method: "POST", token: p.token, body: { action, org: p.orgId, ...data } })).json;
    const { id: agent, key } = await admin("create", { name: "builder" });
    const role = (await admin("role", { name: "reader", permissions: ["discover", "read"] })).id;
    expect((await admin("grant", { agent, role, env: env.ID, secret: "GH", repository: "", approval: false, reveal: true })).error).toBeUndefined();
    const invoke = (action: string, body: object = {}) => call(deps, `/agent/${action}`, { method: "POST", token: key, body });
    const grant = (await invoke("discover")).json.grants[0].id;
    const read = async () => (await invoke("read", { grant })).json.value;
    const onXWing = async () => isPostQuantumBox((await deps.db.one(`SELECT envelope FROM agent_grants WHERE id = $1`, [grant]))!.envelope);
    expect(await read()).toBe("marker");
    await setState(deps, "escrow", true);

    const first = await run(deps, { only: env.ID, ...quiet });
    expect(first.counts["agents still on X25519"]).toBe(1);
    expect(await onXWing()).toBe(false);
    expect((await envRow(deps, env.ID)).pq_key_version).toBe(0);
    expect(await read()).toBe("marker"); // Using the agent gives it its X-Wing key.

    const second = await run(deps, { only: env.ID, ...quiet });
    expect(second.counts["agents still on X25519"]).toBe(0);
    expect(await onXWing()).toBe(true);
    expect(await read()).toBe("marker");
    const row = await envRow(deps, env.ID);
    expect(row.pq_key_version).toBe(row.key_version);
  });

  test("a Vercel sync keeps its access to the environment", async () => {
    const deps = await testDeps({ vercel: { clientId: "x", secret: "y", slug: "envi", syncKey: "19".repeat(32), dashboardTeam: "" } } as never);
    const { p, project, env } = await before(deps, { A: "synced" });
    const settings = vercelSettings(deps.config)!;
    const cipher = await vercelCipher(settings);
    const was = await envRow(deps, env.ID);
    const oldDek = await open((await openUserKey(deps.db, p.userId, Buffer.from(p.kek, "base64url")))!, (await mine(deps, env.ID, p.userId))!.sealed, `envelope|environment|${env.ID}|${was.key_version}`);
    await deps.db.exec(`INSERT INTO vercel_installations (id, org_id, installation_id, team_id) VALUES (gen_random_uuid(), $1, 'icfg_pq', 'team_pq')`, [p.orgId]);
    await deps.db.exec(`INSERT INTO vercel_projects (project_id, installation_id, remote_project_id) SELECT $1, id, 'prj_pq' FROM vercel_installations WHERE installation_id = 'icfg_pq'`, [project.ID]);
    const id = crypto.randomUUID();
    await deps.db.exec(
      `INSERT INTO vercel_environments (id, project_id, environment_id, target, enabled, sealed_key, key_version, encryption, applied_revision) VALUES ($1, $2, $3, 'preview', false, $4, $5, 'dek', $6)`,
      [id, project.ID, env.ID, await cipher.seal(Buffer.from(oldDek).toString("base64"), mappingBound(id, was.key_version)), was.key_version, was.revision],
    );
    await setState(deps, "escrow", true);
    expect((await run(deps, { only: env.ID, ...quiet })).ok).toBe(true);
    const row = (await deps.db.one(`SELECT ve.*, e.revision, e.key_version AS current FROM vercel_environments ve JOIN environments e ON e.id = ve.environment_id WHERE ve.id = $1`, [id]))!;
    expect(row.key_version).toBe(row.current);
    expect(row.applied_revision).toBe(row.revision);
    const dek = Buffer.from(await cipher.open(row.sealed_key, mappingBound(id, row.key_version)), "base64");
    const value = (await deps.db.one(`SELECT v.ciphertext FROM secrets s JOIN secret_versions v ON v.id = s.current_version_id WHERE s.environment_id = $1`, [env.ID]))!;
    expect(await (await aesCipher(dek, true)).open(value.ciphertext, `secret|${env.ID}|A`)).toBe("synced");
  });

  test("writing needs the switch, escrow and the database's name", async () => {
    const deps = await testDeps();
    await setState(deps, "escrow", false);
    await expect(run(deps, quiet)).rejects.toThrow("--start");
    await setState(deps, "keys", true);
    await expect(run(deps, quiet)).rejects.toThrow("escrow");
    expect(() => parseArgs([], "db.example")).toThrow("--host db.example");
    expect(() => parseArgs(["--start", "--host", "copy.example"], "db.example")).toThrow("--host db.example");
    expect(parseArgs(["--dry-run"], "db.example").dryRun).toBe(true);
    expect(parseArgs(["--host", "db.example"], "db.example").host).toBe("db.example");
  });

  test("cutover refuses while escrow is the only way into a value", async () => {
    const deps = await testDeps();
    const { project, env } = await before(deps);
    await deps.db.exec(`DELETE FROM projects WHERE id <> $1`, [project.ID]);
    await setState(deps, "escrow", true);
    await run(deps, { only: env.ID, ...quiet });
    await expect(reencrypt(deps, { cutover: true, ...quiet })).rejects.toThrow("only be opened through escrow");
  });
});
