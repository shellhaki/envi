import { expect, test } from "bun:test";
import { serveInstall } from "../index";

const script = (name: string) => Bun.file(new URL(`../${name}`, import.meta.url)).text();
const get = (path: string, method = "GET", github: typeof fetch = fetch) =>
  serveInstall(new Request(`https://install.envisecrets.com${path}`, { method }), github);

test("every path but /install.ps1 and /health serves install.sh", async () => {
  for (const path of ["/", "/install.sh", "/anything"]) {
    const reply = await get(path);
    expect(reply.headers.get("Content-Type")).toBe("text/x-sh; charset=utf-8");
    expect(await reply.text()).toBe(await script("install.sh"));
  }
});

test("/instance.sh serves the instance installer", async () => {
  const reply = await get("/instance.sh");
  expect(reply.headers.get("Content-Type")).toBe("text/x-sh; charset=utf-8");
  expect(await reply.text()).toBe(await script("instance.sh"));
});

test("/install.ps1 serves the PowerShell script", async () => {
  const reply = await get("/install.ps1");
  expect(reply.headers.get("Content-Type")).toBe("text/plain; charset=utf-8");
  expect(await reply.text()).toBe(await script("install.ps1"));
});

test("/health answers ok and writes are refused", async () => {
  expect(await (await get("/health")).json()).toEqual({ status: "ok" });
  expect((await get("/", "POST")).status).toBe(405);
});
