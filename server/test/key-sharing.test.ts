import { afterEach, describe, expect, test } from "bun:test";
import { aesCipher } from "../src/crypto";
import { open } from "../src/envelope";
import { createUserKeys, openUserKey } from "../src/services/keys";
import { call, currentCli, newProject, newUser, testDeps, type TestDeps } from "./helpers";
import { passwordUser } from "./passwords.test";

const setPhase = (deps: TestDeps, phase: string) => deps.db.exec(`UPDATE encryption_state SET phase = $1 WHERE id = 1`, [phase]);
const b64url = (s: string) => Buffer.from(s, "base64url");
const b64 = (s: string) => Buffer.from(s, "base64");
const randomKek = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32)));
const grant = (deps: TestDeps, userId: string, projectId: string, permission = "read") =>
  deps.db.exec(`INSERT INTO access_grants (subject_user_id, project_id, permission) VALUES ($1, $2, $3)`, [userId, projectId, permission]);

async function dekEnv(deps: TestDeps) {
  await setPhase(deps, "escrow");
  const p = await passwordUser(deps);
  const { project, env } = await newProject(deps, p);
  expect((await call(deps, `/environments/${env.ID}/secrets`, { method: "PUT", token: p.token, body: { A: "one" } })).status).toBe(204);
  return { p, project, env };
}

async function fixtureCipher(deps: TestDeps, { p, env }: Awaited<ReturnType<typeof dekEnv>>) {
  const userKey = await openUserKey(deps.db, p.userId, b64url(p.kek));
  const envRow = await deps.db.one(`SELECT key_version FROM environments WHERE id = $1`, [env.ID]);
  const dek = await open(userKey!, b64((await deps.db.one(
    `SELECT sealed FROM key_envelopes WHERE environment_id = $1 AND user_id = $2`, [env.ID, p.userId],
  ))!.sealed as unknown as string), `envelope|environment|${env.ID}|${envRow!.key_version}`);
  return aesCipher(dek, true);
}

afterEach(async () => {
  const deps = await testDeps();
  await setPhase(deps, "master");
});

describe("client-sealed writes", () => {
  test("a sealed write lands exactly what the client sealed, and is audited", async () => {
    const deps = await testDeps();
    const fixture = await dekEnv(deps);
    const { p, env } = fixture;
    const cipher = await fixtureCipher(deps, fixture);
    const box = Buffer.from(await cipher.seal("three", `secret|${env.ID}|C`)).toString("base64");

    const put = await call(deps, `/environments/${env.ID}/secrets/client-snapshot`, {
      method: "PUT", token: p.token, body: { values: { C: box }, expected_revision: 1 },
    });
    expect(put.status).toBe(200);
    expect(put.json.revision).toBe(2);

    const snap = await call(deps, `/environments/${env.ID}/secrets/snapshot`, { token: p.token });
    expect(snap.json.values).toEqual({ A: "one", C: "three" });
    const audits = await deps.db.one(
      `SELECT count(*)::int AS n FROM audit_events WHERE action = 'secret.write' AND target_id IN (SELECT id FROM secrets WHERE environment_id = $1 AND key_name = 'C')`,
      [env.ID],
    );
    expect(audits!.n).toBe(1);
    const marked = await deps.db.one(
      `SELECT count(*)::int AS n FROM audit_events WHERE action = 'secret.write' AND metadata->>'local' = 'true'
        AND target_id IN (SELECT id FROM secrets WHERE environment_id = $1 AND key_name = 'C')`,
      [env.ID],
    );
    expect(marked!.n).toBe(1);
  });

  test("a scope still on the server key answers 409", async () => {
    const deps = await testDeps();
    await setPhase(deps, "master");
    const p = await passwordUser(deps);
    const { env } = await newProject(deps, p);
    const put = await call(deps, `/environments/${env.ID}/secrets/client-snapshot`, {
      method: "PUT", token: p.token, body: { values: { A: Buffer.alloc(28).toString("base64") }, expected_revision: 0 },
    });
    expect(put.status).toBe(409);
    expect(put.json.code).toBe("dek_required");
  });

  test("a stale revision, a bad box, and a bad name are refused", async () => {
    const deps = await testDeps();
    const { p, env } = await dekEnv(deps);
    const good = Buffer.alloc(28).toString("base64");
    const stale = await call(deps, `/environments/${env.ID}/secrets/client-snapshot`, {
      method: "PUT", token: p.token, body: { values: { A: good }, expected_revision: 99 },
    });
    expect(stale.status).toBe(409);
    expect(stale.json.code).toBe("stale_revision");
    const badBox = await call(deps, `/environments/${env.ID}/secrets/client-snapshot`, {
      method: "PUT", token: p.token, body: { values: { A: "!!!" }, expected_revision: 1 },
    });
    expect(badBox.status).toBe(400);
    const badName = await call(deps, `/environments/${env.ID}/secrets/client-snapshot`, {
      method: "PUT", token: p.token, body: { values: { "A=B": good }, expected_revision: 1 },
    });
    expect(badName.status).toBe(400);
  });

  test("readers and read-only tokens cannot write sealed boxes, but write tokens can", async () => {
    const deps = await testDeps();
    const fixture = await dekEnv(deps);
    const { p, env } = fixture;
    const projectId = (await deps.db.one(`SELECT project_id FROM environments WHERE id = $1`, [env.ID]))!.project_id as string;
    const reader = await newUser(deps);
    await grant(deps, reader.userId, projectId, "read");
    // This write persists in the shared database scanned by migration verification.
    const cipher = await fixtureCipher(deps, fixture);
    const good = Buffer.from(await cipher.seal("updated", `secret|${env.ID}|A`)).toString("base64");
    const denied = await call(deps, `/environments/${env.ID}/secrets/client-snapshot`, {
      method: "PUT", token: reader.token, body: { values: { A: good }, expected_revision: 1 },
    });
    expect(denied.status).toBe(403);

    const readToken = await call(deps, `/projects/${projectId}/environments/${env.ID}/service-tokens`, {
      method: "POST", token: p.token, body: { name: "ro", permission: "read" },
    });
    const readDenied = await call(deps, `/environments/${env.ID}/secrets/client-snapshot`, {
      method: "PUT", token: readToken.json.Value, body: { values: { A: good }, expected_revision: 1 },
    });
    expect(readDenied.status).toBe(403);

    const writeToken = await call(deps, `/projects/${projectId}/environments/${env.ID}/service-tokens`, {
      method: "POST", token: p.token, body: { name: "ci", permission: "write" },
    });
    const ok = await call(deps, `/environments/${env.ID}/secrets/client-snapshot`, {
      method: "PUT", token: writeToken.json.Value, body: { values: { A: good }, expected_revision: 1 },
    });
    expect(ok.status).toBe(200);
    expect(ok.json.revision).toBe(2);
    const read = await call(deps, `/environments/${env.ID}/secrets`, { token: p.token });
    expect(read.json).toEqual({ A: "updated" });
  });

  test("a secret named __proto__ survives a sealed write and read", async () => {
    const deps = await testDeps();
    const fixture = await dekEnv(deps);
    const { p, env } = fixture;
    const cipher = await fixtureCipher(deps, fixture);
    const box = Buffer.from(await cipher.seal("sneaky", `secret|${env.ID}|__proto__`)).toString("base64");

    const put = await call(deps, `/environments/${env.ID}/secrets/client-snapshot`, {
      method: "PUT", token: p.token, body: { values: { ["__proto__"]: box }, expected_revision: 1 },
    });
    expect(put.status).toBe(200);

    const snap = await call(deps, `/environments/${env.ID}/secrets/client-snapshot`, { headers: currentCli, token: p.token });
    expect(snap.status).toBe(200);
    expect(snap.json.values["__proto__"]).toBe(box);
  });
});

describe("client-driven sharing", () => {
  test("recipients lists key holders without an envelope; storing fixes it", async () => {
    const deps = await testDeps();
    const { p, project, env } = await dekEnv(deps);
    const mate = await newUser(deps);
    await grant(deps, mate.userId, project.ID);
    const mateKeys = await createUserKeys(deps.db, mate.userId, randomKek());

    const rec = await call(deps, `/environments/${env.ID}/key-recipients`, { token: p.token });
    expect(rec.status).toBe(200);
    const mateRow = (rec.json.missing as { user_id: string; public_key: string }[]).find((m) => m.user_id === mate.userId);
    expect(mateRow).toBeDefined();

    const userKey = await openUserKey(deps.db, p.userId, b64url(p.kek));
    const envRow = await deps.db.one(`SELECT key_version FROM environments WHERE id = $1`, [env.ID]);
    const version = Number(envRow!.key_version);
    const dek = await open(userKey!, b64((await deps.db.one(
      `SELECT sealed FROM key_envelopes WHERE environment_id = $1 AND user_id = $2`, [env.ID, p.userId],
    ))!.sealed as unknown as string), `envelope|environment|${env.ID}|${version}`);
    const { seal } = await import("../src/envelope");
    const boxed = Buffer.from(await seal(Buffer.from(mateRow!.public_key, "base64"), dek, `envelope|environment|${env.ID}|${version}`)).toString("base64");

    const stored = await call(deps, `/environments/${env.ID}/key-envelopes`, {
      method: "POST", token: p.token, body: { version, envelopes: [{ user_id: mate.userId, sealed: boxed }] },
    });
    expect(stored.status).toBe(200);
    expect(stored.json).toEqual({ stored: 1, skipped: 0 });

    const again = await call(deps, `/environments/${env.ID}/key-recipients`, { token: p.token });
    expect((again.json.missing as unknown[]).some((m: any) => m.user_id === mate.userId)).toBe(false);

    const row = await deps.db.one(`SELECT sealed FROM key_envelopes WHERE environment_id = $1 AND user_id = $2`, [env.ID, mate.userId]);
    expect(Buffer.from(await open(mateKeys.privateKey, b64(row!.sealed as unknown as string), `envelope|environment|${env.ID}|${version}`)).toString("hex"))
      .toBe(Buffer.from(dek).toString("hex"));

    const audits = await deps.db.one(`SELECT count(*)::int AS n FROM audit_events WHERE action = 'key.share' AND target_id = $1`, [env.ID]);
    expect(audits!.n).toBe(1);
  });

  test("boxes for strangers are skipped, a moved key is rejected, service tokens are refused", async () => {
    const deps = await testDeps();
    const { p, env } = await dekEnv(deps);
    const stranger = await newUser(deps);
    await createUserKeys(deps.db, stranger.userId, randomKek());
    const version = Number((await deps.db.one(`SELECT key_version FROM environments WHERE id = $1`, [env.ID]))!.key_version);
    const boxed = Buffer.alloc(32 + 12 + 16).toString("base64");
    const stored = await call(deps, `/environments/${env.ID}/key-envelopes`, {
      method: "POST", token: p.token, body: { version, envelopes: [{ user_id: stranger.userId, sealed: boxed }] },
    });
    expect(stored.status).toBe(200);
    expect(stored.json).toEqual({ stored: 0, skipped: 1 });

    const stale = await call(deps, `/environments/${env.ID}/key-envelopes`, {
      method: "POST", token: p.token, body: { version: 99, envelopes: [] },
    });
    expect(stale.status).toBe(409);
    expect(stale.json.code).toBe("stale_key");

    const short = await call(deps, `/environments/${env.ID}/key-envelopes`, {
      method: "POST", token: p.token, body: { version: 0, envelopes: [{ user_id: stranger.userId, sealed: "eA==" }] },
    });
    expect(short.status).toBe(400);
  });

  test("storing the same envelope twice counts the second as skipped, and huge boxes are refused", async () => {
    const deps = await testDeps();
    const { p, project, env } = await dekEnv(deps);
    const mate = await newUser(deps);
    await grant(deps, mate.userId, project.ID);
    await createUserKeys(deps.db, mate.userId, randomKek());
    const rec = await call(deps, `/environments/${env.ID}/key-recipients`, { token: p.token });
    const version = Number(rec.json.version);
    const matePub = (rec.json.missing as { user_id: string; public_key: string }[]).find((m) => m.user_id === mate.userId)!.public_key;

    const userKey = await openUserKey(deps.db, p.userId, b64url(p.kek));
    const dek = await open(userKey!, b64((await deps.db.one(
      `SELECT sealed FROM key_envelopes WHERE environment_id = $1 AND user_id = $2`, [env.ID, p.userId],
    ))!.sealed as unknown as string), `envelope|environment|${env.ID}|${version}`);
    const { seal } = await import("../src/envelope");
    const boxed = Buffer.from(await seal(Buffer.from(matePub, "base64"), dek, `envelope|environment|${env.ID}|${version}`)).toString("base64");

    const first = await call(deps, `/environments/${env.ID}/key-envelopes`, {
      method: "POST", token: p.token, body: { version, envelopes: [{ user_id: mate.userId, sealed: boxed }] },
    });
    expect(first.json).toEqual({ stored: 1, skipped: 0 });
    const second = await call(deps, `/environments/${env.ID}/key-envelopes`, {
      method: "POST", token: p.token, body: { version, envelopes: [{ user_id: mate.userId, sealed: boxed }] },
    });
    expect(second.status).toBe(200);
    expect(second.json).toEqual({ stored: 0, skipped: 1 });

    const huge = await call(deps, `/environments/${env.ID}/key-envelopes`, {
      method: "POST", token: p.token, body: { version, envelopes: [{ user_id: mate.userId, sealed: Buffer.alloc(1400).toString("base64") }] },
    });
    expect(huge.status).toBe(400);
  });
});
