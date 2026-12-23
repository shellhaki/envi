// Deploys the built website without breaking pages while Cloudflare swaps versions.
//
// For a few minutes after a deploy, some locations run the old version and some the new one. A page
// from one version asks for scripts and styles that the other does not have, and loads broken. So:
//   1. Redeploy the version that is live now, with the new build's files added.
//   2. Once those files answer, deploy the new version, with recent old files kept.
//
// The live version is a copy of the last build deployed from this computer, in .open-next-live. If the
// site runs some other build, step 1 is skipped, because it would roll the site back.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";

export const STATIC = "assets/_next/static";
const NEXT = ".open-next";
const LIVE = ".open-next-live";
const SITE = "https://envisecrets.com";
const KEEP_DAYS = 7; // a tab left open this long can still load its files

const buildId = (dir: string) => readFileSync(join(dir, "assets/BUILD_ID"), "utf8").trim();
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

const staticFiles = (dir: string) =>
  readdirSync(join(dir, STATIC), { recursive: true, encoding: "utf8" }).filter((name) => statSync(join(dir, STATIC, name)).isFile());

// addMissing copies recent static files that `to` lacks, keeping their dates, and returns their names.
export function addMissing(from: string, to: string, days = KEEP_DAYS): string[] {
  const oldest = Date.now() - days * 86_400_000;
  const added: string[] = [];
  for (const name of staticFiles(from)) {
    const source = join(from, STATIC, name);
    const target = join(to, STATIC, name);
    if (statSync(source).mtimeMs < oldest || existsSync(target)) continue;
    mkdirSync(dirname(target), { recursive: true });
    cpSync(source, target, { preserveTimestamps: true });
    added.push(name);
  }
  return added;
}

async function liveBuildId(): Promise<string> {
  const reply = await fetch(`${SITE}/BUILD_ID?${Date.now()}`, { signal: AbortSignal.timeout(15_000) });
  if (!reply.ok) throw new Error(`${SITE}/BUILD_ID answered ${reply.status}`);
  return (await reply.text()).trim();
}

// waitFor returns once every file answers five times in a row, or false after four minutes.
export async function waitFor(names: string[], site = SITE, pause = 3_000, limit = 240_000): Promise<boolean> {
  const end = Date.now() + limit;
  const answers = async (name: string) => {
    const path = name.split("/").map(encodeURIComponent).join("/");
    const reply = await fetch(`${site}/_next/static/${path}`, { method: "HEAD", signal: AbortSignal.timeout(10_000) }).catch(() => null);
    return reply?.ok === true;
  };
  for (let clean = 0; clean < 5; ) {
    if (Date.now() > end) return false;
    let ok = true;
    // Six at a time, as a browser would.
    for (let i = 0; ok && i < names.length; i += 6) ok = (await Promise.all(names.slice(i, i + 6).map(answers))).every(Boolean);
    clean = ok ? clean + 1 : 0;
    if (clean < 5) await sleep(pause);
  }
  return true;
}

function deploy(dir: string) {
  const run = spawnSync("bunx", ["wrangler", "deploy", join(dir, "worker.js"), "--assets", join(dir, "assets")], {
    stdio: "inherit",
    // Without this, wrangler sees an OpenNext project and starts OpenNext's own deploy instead.
    env: { ...process.env, OPEN_NEXT_DEPLOY: "true" },
  });
  if (run.status !== 0) process.exit(run.status || 1);
}

async function main() {
  const live = await liveBuildId();
  const saved = existsSync(LIVE) ? buildId(LIVE) : "";
  if (saved === live) {
    console.log(`Adding ${addMissing(NEXT, LIVE).length} new files to the live version.`);
    deploy(LIVE);
    // Every file, not only the ones just added: an earlier run may have stopped before they went live.
    if (!(await waitFor(staticFiles(NEXT)))) console.warn("Some new files still do not answer. Deploying anyway; a few pages may load badly for some minutes.");
    addMissing(LIVE, NEXT);
  } else {
    console.warn("The live site was not deployed from this computer, so its files cannot be kept. Pages may load badly for a few minutes.");
  }
  deploy(NEXT);
  rmSync(LIVE, { recursive: true, force: true });
  cpSync(NEXT, LIVE, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true });
}

if (process.argv[1]?.endsWith("scripts/deploy.ts")) await main();
