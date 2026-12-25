// The Cloudflare Workers entry. Workers can't keep connections between requests, so each
// request (and each cron run) opens its own Neon pool and closes it afterwards.
// This is Envi Cloud: it signs in by email code only. Password sign-in (a users file) and the
// immediate billing pass at start-up belong to server.ts, which is what a self-hosted instance runs.

import { neonConfig, Pool, types } from "@neondatabase/serverless";
import { app } from "./app";
import { readConfig } from "./config";
import { makeDb, useTypes } from "./db";
import { durableLive, ProjectLive } from "./live";
import { upstashRedis } from "./redis";
import { counts } from "./services/admin";
import { billingPass } from "./services/billing";
import { couponDesk } from "./services/coupons";
import { syncVercelEnvironments } from "./services/vercel";
import { rotateDueSecrets } from "./services/secrets";
import { makeDeps } from "./setup";

useTypes(types);
neonConfig.poolQueryViaFetch = false;

// Settings are strings; LIVE is the Durable Object binding from wrangler.toml, ADMIN the envi-admin Worker.
type Env = Record<string, string> & { LIVE?: DurableObjectNamespace<ProjectLive>; ADMIN?: Admin };
type Admin = { accountCreated(service: "secrets"): Promise<void> };

export { ProjectLive };

async function depsFor(env: Env, ctx: ExecutionContext) {
  if (env.NEON_LOCAL_PROXY) useLocalProxy(env.NEON_LOCAL_PROXY);
  const config = readConfig(env);
  const pool = new Pool({ connectionString: config.databaseUrl });
  pool.on("error", (err: Error) => console.error(`database: ${err.message}`)); // a dropped idle connection, not a failed query
  const db = makeDb(pool);
  const redis = upstashRedis(config.upstashUrl, config.upstashToken);
  const live = env.LIVE ? durableLive(env.LIVE) : null;
  const deps = await makeDeps(config, db, redis, (work) => ctx.waitUntil(work.catch((err) => console.error(err))), null, live);
  if (env.ADMIN) deps.countAccount = () => env.ADMIN!.accountCreated("secrets");
  return { deps, db };
}

// useLocalProxy points the driver at a plain WebSocket proxy (test/worker/compose.yml) instead of Neon.
function useLocalProxy(address: string) {
  neonConfig.wsProxy = () => `${address}/v1`;
  neonConfig.useSecureWebSocket = false;
  neonConfig.pipelineTLS = false;
  neonConfig.pipelineConnect = false;
}

// What the Envi admin page reads, over a private service binding: totals only, never whose. It has no public address,
// because only the default export below answers the internet.
export const Counts = {
  async fetch(_: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const { db } = await depsFor(env, ctx);
    try {
      return Response.json(await counts(db));
    } finally {
      ctx.waitUntil(db.end());
    }
  },
};

// Where the Envi admin page makes and cancels coupons. Private in the same way.
export const Coupons = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const { db } = await depsFor(env, ctx);
    try {
      return await couponDesk(db, request);
    } finally {
      ctx.waitUntil(db.end());
    }
  },
};

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const { deps, db } = await depsFor(env, ctx);
    const response = await app.fetch(request, { deps }, ctx);
    ctx.waitUntil(db.end());
    return response;
  },

  // Runs hourly (see wrangler.toml): counts people, closes finished months, retries failed charges,
  // and rotates the secret values past their rotation interval.
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const { deps, db } = await depsFor(env, ctx);
    try {
      if (event.cron === "* * * * *") {
        await syncVercelEnvironments(deps);
      } else {
        await billingPass(deps);
        await rotateDueSecrets(deps);
      }
    } finally {
      await db.end();
    }
  },
};
