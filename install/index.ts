// The install-script Worker for install.envisecrets.com, so installing the CLI is a one-liner.
// The scripts are bundled in at deploy time (see the [[rules]] in wrangler.toml).

import installSh from "./install.sh";
import installPs1 from "./install.ps1";
import instanceSh from "./instance.sh";
import desktopSh from "./desktop.sh";

const sh = { "Content-Type": "text/x-sh; charset=utf-8" };
const ps1 = { "Content-Type": "text/plain; charset=utf-8" };

const REPO = "shellhaki/envi";
// The Mac app's releases are tagged desktop-v<version> and never marked "latest", so the CLI
// installer, which reads the latest release, keeps finding the CLI.
const DESKTOP_TAG = "desktop-v";
const DMG = "Envi.dmg";
const UPDATE_MANIFEST = "latest.json";

type Release = { tag_name: string; draft: boolean; prerelease: boolean; assets: { name: string; browser_download_url: string }[] };

// desktopAsset finds a file in the newest published desktop release.
async function desktopAsset(name: string, get: typeof fetch): Promise<string | null> {
  const res = await get(`https://api.github.com/repos/${REPO}/releases?per_page=30`, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "envi-install" },
    // GitHub allows few anonymous calls an hour; five minutes of caching keeps well under it.
    cf: { cacheTtl: 300, cacheEverything: true },
  } as RequestInit);
  if (!res.ok) return null;
  const releases = (await res.json()) as Release[];
  const release = releases.find((r) => !r.draft && !r.prerelease && r.tag_name.startsWith(DESKTOP_TAG));
  return release?.assets.find((a) => a.name === name)?.browser_download_url ?? null;
}

export async function serveInstall(request: Request, get: typeof fetch = fetch): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("method not allowed", { status: 405 });
  if (pathname === "/health") return Response.json({ status: "ok" });
  // The Mac app: /desktop downloads it; /desktop/latest.json is what the app's updater reads.
  if (pathname === "/desktop" || pathname === "/desktop/latest.json") {
    const url = await desktopAsset(pathname === "/desktop" ? DMG : UPDATE_MANIFEST, get).catch(() => null);
    if (!url) return new Response("No desktop release yet.", { status: 404 });
    return Response.redirect(url, 302);
  }
  if (pathname === "/install.ps1") return new Response(installPs1, { headers: ps1 });
  if (pathname === "/instance.sh") return new Response(instanceSh, { headers: sh });
  if (pathname === "/desktop.sh") return new Response(desktopSh, { headers: sh });
  // curl | sh ignores the path, so every other path serves the shell script.
  return new Response(installSh, { headers: sh });
}

export default { fetch: (request: Request) => serveInstall(request) };
