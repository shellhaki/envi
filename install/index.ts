// The install-script Worker for install.envisecrets.com, so installing the CLI is a one-liner.
// The scripts are bundled in at deploy time (see the [[rules]] in wrangler.toml).

import installSh from "./install.sh";
import installPs1 from "./install.ps1";
import instanceSh from "./instance.sh";
import authenticatorSh from "./authenticator.sh";
import authenticatorPs1 from "./authenticator.ps1";

const sh = { "Content-Type": "text/x-sh; charset=utf-8" };
const ps1 = { "Content-Type": "text/plain; charset=utf-8" };

const AUTHENTICATOR_REPO = "envilabs/envi-authenticator";

// Envi Authenticator's file for each system. The names have the version in them, so they are found by how they end.
const AUTHENTICATOR_FILES: Record<string, string> = {
  "/authenticator": "_universal.dmg",
  "/authenticator/mac": "_universal.dmg",
  "/authenticator/windows": "_x64-setup.exe",
  "/authenticator/deb": "_amd64.deb",
  "/authenticator/rpm": ".x86_64.rpm",
  "/authenticator/appimage": "_amd64.AppImage",
  "/authenticator/android": "_android.apk",
};

type Release = { tag_name: string; draft: boolean; prerelease: boolean; assets: { name: string; browser_download_url: string }[] };

// newestAsset finds a file in the newest published release whose tag starts with `tag`.
async function newestAsset(repo: string, tag: string, wanted: (name: string) => boolean, get: typeof fetch): Promise<string | null> {
  const res = await get(`https://api.github.com/repos/${repo}/releases?per_page=30`, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "envi-install" },
    // GitHub allows few anonymous calls an hour; five minutes of caching keeps well under it.
    cf: { cacheTtl: 300, cacheEverything: true },
  } as RequestInit);
  if (!res.ok) return null;
  const releases = (await res.json()) as Release[];
  const release = releases.find((r) => !r.draft && !r.prerelease && r.tag_name.startsWith(tag) && r.assets.some((a) => wanted(a.name)));
  return release?.assets.find((a) => wanted(a.name))?.browser_download_url ?? null;
}

export async function serveInstall(request: Request, get: typeof fetch = fetch): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("method not allowed", { status: 405 });
  if (pathname === "/health") return Response.json({ status: "ok" });
  const end = AUTHENTICATOR_FILES[pathname];
  if (end) {
    const url = await newestAsset(AUTHENTICATOR_REPO, "v", (name) => name.endsWith(end), get).catch(() => null);
    if (!url) return new Response("Envi Authenticator isn't released for this system yet.", { status: 404 });
    return Response.redirect(url, 302);
  }
  if (pathname === "/authenticator.sh") return new Response(authenticatorSh, { headers: sh });
  if (pathname === "/authenticator.ps1") return new Response(authenticatorPs1, { headers: ps1 });
  // A mistyped address must not hand out the CLI's script as if it were the app.
  if (pathname.startsWith("/authenticator")) return new Response("There is no such file. See https://envisecrets.com/authenticator", { status: 404 });
  if (pathname.startsWith("/desktop")) return new Response("The desktop app is gone. Install the CLI instead.", { status: 404 });
  if (pathname === "/install.ps1") return new Response(installPs1, { headers: ps1 });
  if (pathname === "/instance.sh") return new Response(instanceSh, { headers: sh });
  // curl | sh ignores the path, so every other path serves the shell script.
  return new Response(installSh, { headers: sh });
}

export default { fetch: (request: Request) => serveInstall(request) };
