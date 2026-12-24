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

test("/desktop.sh serves the Mac app installer", async () => {
  const reply = await get("/desktop.sh");
  expect(reply.headers.get("Content-Type")).toBe("text/x-sh; charset=utf-8");
  expect(await reply.text()).toBe(await script("desktop.sh"));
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

// A stand-in for the GitHub releases API.
const releases = (list: unknown[], status = 200) => (async () => Response.json(list, { status })) as unknown as typeof fetch;
const asset = (name: string) => ({ name, browser_download_url: `https://github.com/dl/${name}` });

test("/desktop sends the newest published desktop build, skipping CLI releases, drafts and pre-releases", async () => {
  const github = releases([
    { tag_name: "v1.9.0", draft: false, prerelease: false, assets: [asset("envi_darwin_arm64.tar.gz")] },
    { tag_name: "desktop-v0.3.0", draft: true, prerelease: false, assets: [asset("Envi.dmg")] },
    { tag_name: "desktop-v0.2.1", draft: false, prerelease: true, assets: [asset("Envi.dmg")] },
    { tag_name: "desktop-v0.2.0", draft: false, prerelease: false, assets: [asset("Envi.dmg"), asset("latest.json")] },
    { tag_name: "desktop-v0.1.0", draft: false, prerelease: false, assets: [asset("Envi.dmg")] },
  ]);
  const dmg = await get("/desktop", "GET", github);
  expect(dmg.status).toBe(302);
  expect(dmg.headers.get("Location")).toBe("https://github.com/dl/Envi.dmg");
  const manifest = await get("/desktop/latest.json", "GET", github);
  expect(manifest.headers.get("Location")).toBe("https://github.com/dl/latest.json");
});

test("/desktop is a 404 until there is a desktop release, or when GitHub fails", async () => {
  expect((await get("/desktop", "GET", releases([{ tag_name: "v1.0.0", draft: false, prerelease: false, assets: [] }]))).status).toBe(404);
  expect((await get("/desktop", "GET", releases([], 403))).status).toBe(404);
  const broken = (async () => { throw new Error("network"); }) as unknown as typeof fetch;
  expect((await get("/desktop/latest.json", "GET", broken)).status).toBe(404);
});

test("/authenticator sends the newest Mac build that has a file, and its script installs it", async () => {
  const release = (tag_name: string, assets: unknown[], draft = false) => ({ tag_name, draft, prerelease: false, assets });
  let asked = "";
  const github = (async (url: string) => {
    asked = url;
    return Response.json([
      release("v0.3.0", [asset("Envi.Authenticator_0.3.0_universal.dmg")], true),
      release("v0.2.0", []), // still building
      release("v0.1.1", [asset("Envi.Authenticator_universal.app.tar.gz"), asset("Envi.Authenticator_0.1.1_universal.dmg")]),
    ]);
  }) as unknown as typeof fetch;
  expect((await get("/authenticator", "GET", github)).headers.get("Location")).toBe("https://github.com/dl/Envi.Authenticator_0.1.1_universal.dmg");
  expect(asked).toStartWith("https://api.github.com/repos/envilabs/envi-authenticator/releases");
  expect((await get("/authenticator", "GET", releases([]))).status).toBe(404);
  expect(await (await get("/authenticator.sh")).text()).toBe(await script("authenticator.sh"));
});
