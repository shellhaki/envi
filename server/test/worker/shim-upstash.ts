import { RedisClient } from "bun";
// Dev-only Upstash REST shim in front of a plain local Redis.
// Speaks just enough of the Upstash REST protocol for @upstash/redis: single commands as JSON arrays, pipelines as arrays of arrays. Not for production.
const TOKEN = process.env.SRH_TOKEN ?? "local-token";
const client = new RedisClient(process.env.SRH_CONNECTION_STRING ?? "redis://127.0.0.1:6379");
type Cmd = [string, ...string[]];
async function run(cmd: Cmd): Promise<unknown> {
  const [name, ...args] = cmd;
  switch (name.toUpperCase()) {
    case "PING": return "PONG";
    case "GET": return client.get(args[0]);
    case "SET": return args[2] ? client.set(args[0], args[1], "EX", Number(args[3])) : client.set(args[0], args[1]);
    case "DEL": return client.del(...args);
    case "INCR": return client.incr(args[0]);
    case "EXPIRE": return client.expire(args[0], Number(args[1]));
    default: throw new Error("unsupported command " + name);
  }
}
Bun.serve({
  port: Number(process.env.PORT ?? 5438),
  async fetch(req) {
    if (req.headers.get("authorization") !== "Bearer " + TOKEN) return new Response("unauthorized", { status: 401 });
    const body = await req.json().catch(() => null) as unknown;
    try {
      if (Array.isArray(body) && body.length > 0 && Array.isArray(body[0])) {
        const results = [];
        for (const cmd of body as Cmd[]) results.push({ result: await run(cmd) });
        return Response.json(results);
      }
      return Response.json({ result: await run(body as Cmd) });
    } catch (err) {
      return Response.json({ error: String(err) }, { status: 500 });
    }
  },
});
console.log("upstash shim listening");
