import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { addMissing, STATIC, waitFor } from "./deploy";

const root = mkdtempSync(join(tmpdir(), "envi-deploy-"));
afterAll(() => rmSync(root, { recursive: true }));

function put(build: string, name: string, text: string, daysOld = 0) {
  const path = join(root, build, STATIC, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  const date = new Date(Date.now() - daysOld * 86_400_000);
  utimesSync(path, date, date);
  return path;
}

test("copies recent files the other build lacks, and never overwrites", () => {
  put("old", "css/shared.css", "old");
  put("new", "css/shared.css", "new");
  put("old", "chunks/app/(app)/page-1.js", "page", 2);
  put("old", "chunks/ancient.js", "x", 8);
  expect(addMissing(join(root, "old"), join(root, "new"))).toEqual(["chunks/app/(app)/page-1.js"]);
  const file = (name: string) => join(root, "new", STATIC, name);
  expect(readFileSync(file("css/shared.css"), "utf8")).toBe("new");
  expect(existsSync(file("chunks/ancient.js"))).toBe(false);
  // The date survives the copy, so the file still expires after a chain of deploys.
  expect(Date.now() - statSync(file("chunks/app/(app)/page-1.js")).mtimeMs).toBeGreaterThan(86_400_000);
});

async function serve(status: () => number) {
  const server = createServer((_, reply) => reply.writeHead(status()).end());
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, stop: () => { server.closeAllConnections(); server.close(); } };
}

describe("waiting for new files", () => {
  test("starts counting again after a miss", async () => {
    let calls = 0;
    const server = await serve(() => (++calls === 3 ? 404 : 200));
    expect(await waitFor(["a.js"], server.url, 1)).toBe(true);
    expect(calls).toBe(8);
    server.stop();
  });
  test("gives up when a file never answers", async () => {
    const server = await serve(() => 404);
    expect(await waitFor(["a.js"], server.url, 1, 50)).toBe(false);
    server.stop();
  });
});
