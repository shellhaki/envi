// The install-script Worker for install.envisecrets.com, so installing the CLI is a one-liner.
// The scripts are bundled in at deploy time (see the [[rules]] in wrangler.toml).

import installSh from "./install.sh";
import installPs1 from "./install.ps1";
import instanceSh from "./instance.sh";

const sh = { "Content-Type": "text/x-sh; charset=utf-8" };
const ps1 = { "Content-Type": "text/plain; charset=utf-8" };

export async function serveInstall(request: Request, get: typeof fetch = fetch): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("method not allowed", { status: 405 });
  if (pathname === "/health") return Response.json({ status: "ok" });
  if (pathname.startsWith("/desktop")) return new Response("The desktop app is gone. Install the CLI instead.", { status: 404 });
  if (pathname === "/install.ps1") return new Response(installPs1, { headers: ps1 });
  if (pathname === "/instance.sh") return new Response(instanceSh, { headers: sh });
  // curl | sh ignores the path, so every other path serves the shell script.
  return new Response(installSh, { headers: sh });
}

export default { fetch: (request: Request) => serveInstall(request) };
