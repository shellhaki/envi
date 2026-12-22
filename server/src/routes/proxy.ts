import { open, publicKeyOf, seal } from "../envelope";
import type { Row } from "../db";
import { fail, param, whoOf, type Ctx } from "../http";
import { allow } from "../services/access";
import { cipherFor, markOf, secretBound } from "../services/keys";
import {
  parseProxyUrl, pathMatches, providerFor, PROXY_METHODS, validHeaderName,
  validHeaderTemplate, validHost, validPathPrefix,
} from "../services/proxy";
import { taskApprovalEmail } from "../emails/taskApproval";

const denied = (c: Ctx) => fail(c, 403, "forbidden", "Connection unavailable");
const id = (v: unknown) => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);
const secretName = (v: unknown) =>
  typeof v === "string" && /^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(v);
const bound = (env: string, name: string) => `proxy|${env}|${name}`;
const MAX_BODY = 262144;
const MAX_RESPONSE = 1048576;

// proxyKeys returns the proxy key pair, or null when the proxy is off. The
// private half lives only in the API server's environment; a person opting a
// secret in seals a copy to the public half. That is an explicit trade: that
// one secret leaves end-to-end encryption so Envi can attach it server-side.
function proxyKeys(c: Ctx) {
  const raw = c.env.deps.config.proxyPrivateKey;
  if (!raw) return null;
  const privateKey = Buffer.from(raw, "base64");
  if (privateKey.length !== 32) return null;
  return { privateKey: new Uint8Array(privateKey), publicKey: publicKeyOf(new Uint8Array(privateKey)) };
}

const scope = ` FROM agent_connections ac JOIN projects p ON p.id=ac.project_id
  JOIN agents a ON a.id=ac.agent_id AND a.org_id=p.org_id
  JOIN environments e ON e.project_id=p.id AND (NOT e.is_production OR ac.production)
  WHERE p.kind='cloud' AND a.state='active' AND a.expires_at>now()`;

async function receipt(c: Ctx, conn: string, env: string, name: string,
  host: string, method: string, path: string, outcome: string, status?: number) {
  await c.env.deps.db.exec(
    `INSERT INTO agent_proxy_receipts(connection_id,environment_id,secret_name,host,method,path,outcome,status_code)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
    [conn, env, name, host, method, path, outcome, status ?? null],
  ).catch(() => {});
}

// execute makes the upstream call with the secret attached. The agent's own
// Authorization/Cookie headers are dropped, redirects are not followed (a
// redirect could point somewhere the policy never approved), and the reply
// is size-capped. Only the response goes back to the agent.
async function execute(c: Ctx, url: URL, method: string, headers: unknown,
  body: unknown, headerName: string, headerTemplate: string, value: string) {
  const out = new Headers();
  if (headers && typeof headers === "object" && !Array.isArray(headers)) {
    const entries = Object.entries(headers as Record<string, unknown>);
    if (entries.length > 32) return null;
    for (const [name, v] of entries) {
      if (typeof v !== "string" || v.length > 4096 || /[\r\n]/.test(v)) return null;
      const lower = name.toLowerCase();
      if (["authorization", "cookie", "host", "content-length", "connection",
        "x-forwarded-for", "x-forwarded-host", "cf-connecting-ip"].includes(lower)) continue;
      if (!validHeaderName(name)) return null;
      out.set(name, v);
    }
  }
  if (body !== undefined && body !== null && typeof body !== "string") return null;
  if (typeof body === "string" && body.length > MAX_BODY) return null;
  if (/[\r\n]/.test(value)) return null;
  out.set(headerName, headerTemplate.replace("{secret}", value));
  const fetchFn = c.env.deps.fetchFn ?? fetch;
  const res = await fetchFn(url.toString(), {
    method,
    headers: out,
    body: method === "GET" || method === "HEAD" ? undefined : (body as string | undefined),
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
  });
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.length > MAX_RESPONSE) throw new Error("response too large");
  const type = res.headers.get("content-type") ?? "";
  const textual = /json|text|xml|form|javascript/.test(type);
  return {
    status: res.status,
    content_type: type || undefined,
    ...(textual
      ? { body: new TextDecoder().decode(buf) }
      : { body_base64: Buffer.from(buf).toString("base64") }),
  };
}

// agentProxy is POST /agent/proxy: the agent names a secret and a request;
// policy decides, a person decides crossings, the value never returns.
export async function agentProxy(c: Ctx, agent: Row, b: Row) {
  const deps = c.env.deps;
  if (!id(b.environment) || !secretName(b.secret) ||
      !PROXY_METHODS.includes(b.method))
    return fail(c, 400, "invalid", "Send environment, secret, method and an https url");
  const url = parseProxyUrl(b.url);
  if (!url)
    return fail(c, 400, "invalid_url",
      "The proxy only calls public https URLs on port 443. Private, loopback and metadata addresses are refused.");
  const keys = proxyKeys(c);
  if (!keys)
    return fail(c, 503, "proxy_unavailable", "The secret proxy is not configured on this Envi instance.");
  const env = b.environment, name = b.secret, method = b.method as string;
  const conn = await deps.db.one(
    "SELECT ac.*,e.is_production,e.name environment,p.name project,p.id project_id" +
      scope + " AND a.id=$1 AND e.id=$2",
    [agent.id, env],
  );
  if (!conn) return denied(c);
  const opted = await deps.db.one(
    "SELECT (to_jsonb(secrets)->>'proxy_opt_out')::boolean AS proxy_opt_out,current_version_id FROM secrets WHERE environment_id=$1 AND key_name=$2 AND deleted_at IS NULL",
    [env, name]);
  // A deleted (or never-filled) secret has nothing to attach: the sealed copy
  // in a policy or an approved-once card must never outlive the secret itself.
  if (!opted?.current_version_id) {
    await receipt(c, conn.id, env, name, url.hostname, method, url.pathname, "denied");
    return fail(c, 403, "proxy_secret_unavailable",
      "That secret does not exist in this environment, so the proxy cannot attach it.");
  }
  if (opted.proxy_opt_out) {
    await receipt(c, conn.id, env, name, url.hostname, method, url.pathname, "denied");
    return fail(c, 403, "proxy_opted_out",
      "A manager opted this secret out of the proxy. It stays on the approved-task flow.");
  }
  const path = url.pathname;
  const policy = await deps.db.one(
    `SELECT * FROM agent_proxy_policies WHERE connection_id=$1 AND environment_id=$2
      AND secret_name=$3 AND host=$4`,
    [conn.id, env, name, url.hostname],
  );
  // The sealed value must be the secret's current version. A rotation that
  // did not refresh the policy makes it stale: fall through to a fresh card
  // instead of sending the old value upstream.
  const matches = policy && policy.version_id === opted.current_version_id &&
    policy.methods.includes(method) &&
    pathMatches(policy.path_prefix, path) &&
    (!conn.is_production || policy.allow_production);

  if (matches) {
    const recent = await deps.db.one(
      `SELECT count(*)::int AS n FROM agent_proxy_receipts
        WHERE connection_id=$1 AND outcome='allowed' AND created_at>now()-interval '1 minute'`,
      [conn.id],
    );
    if (recent!.n >= policy.rate_per_minute) {
      await receipt(c, conn.id, env, name, url.hostname, method, path, "rate_limited");
      return fail(c, 429, "limited", "Proxy rate limit reached for this policy. Try again in a minute.");
    }
    try {
      const value = new TextDecoder().decode(
        await open(keys.privateKey, policy.sealed_value, bound(env, name)));
      const result = await execute(c, url, method, b.headers, b.body,
        policy.header_name, policy.header_template, value);
      if (!result) return fail(c, 400, "invalid", "Check the headers and body (256 KB max)");
      await receipt(c, conn.id, env, name, url.hostname, method, path, "allowed", result.status);
      await deps.db.exec(
        "INSERT INTO agent_events(agent_id,action,target) VALUES($1,'proxy',$2)",
        [agent.id, env + "/" + name + " " + method + " " + url.hostname + path],
      ).catch(() => {});
      return c.json(result);
    } catch {
      await receipt(c, conn.id, env, name, url.hostname, method, path, "error");
      return fail(c, 502, "provider_error", "The upstream request failed or its response was too large.");
    }
  }

  // Crossing policy: a card, like task approvals. Deny is remembered for the
  // exact request; allow-once is claimed atomically on the retry.
  const reason = conn.is_production && policy ? "production" : "new_destination";
  await deps.db.exec(
    `UPDATE agent_proxy_requests SET status='expired'
      WHERE connection_id=$1 AND environment_id=$2 AND status IN ('pending','approved_once')
        AND (expires_at<=now() OR session_id IN (SELECT id FROM agent_sessions WHERE ended_at IS NOT NULL OR seen_at<=now()-interval '60 seconds'))`,
    [conn.id, env],
  );
  let openReq: Row | null | undefined = await deps.db.one(
    `SELECT * FROM agent_proxy_requests WHERE connection_id=$1 AND environment_id=$2
      AND secret_name=$3 AND host=$4 AND method=$5 AND path=$6
      AND status IN ('pending','approved_once','denied')
      ORDER BY created_at DESC LIMIT 1`,
    [conn.id, env, name, url.hostname, method, path],
  );
  if (openReq?.status === "approved_once" && openReq.version_id !== opted.current_version_id) {
    // Approved for a version that has since rotated: expire it and file a
    // fresh card below rather than spending the approval on a stale value.
    await deps.db.exec(
      "UPDATE agent_proxy_requests SET status='expired',sealed_value=NULL WHERE id=$1 AND status='approved_once'",
      [openReq.id]);
    openReq = null;
  }
  if (openReq?.status === "approved_once" && openReq.sealed_value) {
    const claimed = await deps.db.one(
      "UPDATE agent_proxy_requests SET status='consumed' WHERE id=$1 AND status='approved_once' AND expires_at>now() AND session_id IS NOT DISTINCT FROM $2::uuid RETURNING id",
      [openReq.id,c.req.header("X-Envi-Session") ?? null],
    );
    if (!claimed)
      return fail(c, 403, "proxy_approval_required", "That approval was already used. Ask again.");
    try {
      const value = new TextDecoder().decode(
        await open(keys.privateKey, openReq.sealed_value, bound(env, name)));
      const provider = providerFor(name);
      const result = await execute(c, url, method, b.headers, b.body,
        provider?.headerName ?? "Authorization",
        provider?.headerTemplate ?? "Bearer {secret}", value);
      if (!result) return fail(c, 400, "invalid", "Check the headers and body (256 KB max)");
      await receipt(c, conn.id, env, name, url.hostname, method, path, "allowed", result.status);
      return c.json(result);
    } catch {
      await receipt(c, conn.id, env, name, url.hostname, method, path, "error");
      return fail(c, 502, "provider_error", "The upstream request failed or its response was too large.");
    }
  }
  if (openReq?.status === "denied") {
    await receipt(c, conn.id, env, name, url.hostname, method, path, "denied");
    return c.json({ error: "proxy_denied",
      message: "A person denied this exact proxy request. Change the request or ask them to reconsider in Secrets.",
      approval: { id: openReq.id, status: "denied", reason: openReq.reason } }, 403);
  }
  if (!openReq) {
    const recent = await deps.db.one(
      "SELECT count(*)::int AS n FROM agent_proxy_requests WHERE connection_id=$1 AND created_at>now()-interval '1 hour'",
      [conn.id],
    );
    if (recent!.n >= 20)
      return fail(c, 429, "limited", "Too many proxy approval requests recently. Answer the pending cards in Secrets first.");
    openReq = await deps.db.one(
      `INSERT INTO agent_proxy_requests(connection_id,environment_id,secret_name,host,method,path,reason,session_id)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (connection_id,environment_id,secret_name,host,method,path)
         WHERE status IN ('pending','approved_once','denied') DO NOTHING
       RETURNING *`,
      [conn.id, env, name, url.hostname, method, path, reason, c.req.header("X-Envi-Session") ?? null],
    );
    if (openReq) {
      const managers = await deps.db.query(
        `SELECT DISTINCT u.email FROM users u
          WHERE u.id IN (SELECT m.user_id FROM memberships m JOIN projects p ON p.org_id=m.org_id
                          WHERE p.id=$1 AND m.role IN ('owner','admin')
                         UNION SELECT g.subject_user_id FROM active_access_grants g
                          WHERE g.project_id=$1 AND g.permission='manage'
                            AND (g.environment_id=$2 OR (g.environment_id IS NULL AND NOT COALESCE((SELECT is_production FROM environments WHERE id=$2), false))))`,
        [conn.project_id, env],
      );
      deps.background(
        deps.mailer.sendMany(managers.map((m: Row) => taskApprovalEmail(
          m.email, agent.name, `${method} ${url.hostname}${path} with ${name}`,
          conn.project, conn.environment, [name], reason, deps.config.webUrl,
        ))).catch(() => 0),
      );
    }
  }
  await receipt(c, conn.id, env, name, url.hostname, method, path, "pending");
  return c.json({ error: "proxy_approval_required",
    message: `Waiting for a person to allow ${agent.name} to call ${method} ${url.hostname}${path} with ${name} in Secrets. The secret value is never sent to the agent.`,
    approval: { id: openReq?.id, status: "pending", reason } }, 403);
}

// sealSecret reads the current value with the manager's session keys and
// seals a copy to the proxy. Returns null when the secret is absent.
async function sealSecret(c: Ctx, env: string, name: string) {
  const keys = proxyKeys(c);
  if (!keys) return null;
  const deps = c.env.deps;
  const cipher = await cipherFor(deps, whoOf(c), { kind: "environment", id: env }, true);
  const state = await deps.db.one(
    "SELECT encryption,key_version FROM environments WHERE id=$1", [env]);
  if (!state || cipher.mark !== markOf({ encryption: state.encryption, key_version: state.key_version }))
    return null;
  const current = await deps.db.one(
    `SELECT s.current_version_id,v.ciphertext FROM secrets s
      JOIN secret_versions v ON v.id=s.current_version_id
      WHERE s.environment_id=$1 AND s.key_name=$2 AND s.deleted_at IS NULL`,
    [env, name],
  );
  if (!current) return null;
  const value = await cipher.open(current.ciphertext, secretBound(env, name));
  if (/[\r\n]/.test(value)) return null;
  const sealed = await seal(keys.publicKey, new TextEncoder().encode(value), bound(env, name));
  return { sealed: Buffer.from(sealed), versionId: current.current_version_id };
}

// listProxy returns policies, pending cards, receipts and the connections a
// manager can create a policy for. Secret names only, never values.
export async function listProxy(c: Ctx) {
  const env = param(c, "id"), user = c.get("userId"), deps = c.env.deps;
  if (!id(env) || !user || c.get("userPermission")) return denied(c);
  try {
    await allow(deps.db, user, env, "write");
  } catch {
    return denied(c);
  }
  const [policies, pending, receipts, connections, secrets] = await Promise.all([
    deps.db.query(
      `SELECT pol.id,a.name agent,pol.secret_name,pol.host,pol.methods,pol.path_prefix,
              pol.header_name,pol.header_template,pol.rate_per_minute,pol.allow_production,to_jsonb(pol)->>'source' AS source,
              pol.created_at,e.is_production
         FROM agent_proxy_policies pol
         JOIN agent_connections ac ON ac.id=pol.connection_id
         JOIN agents a ON a.id=ac.agent_id
         JOIN environments e ON e.id=pol.environment_id
        WHERE pol.environment_id=$1 ORDER BY pol.secret_name,pol.host`, [env]),
    deps.db.query(
      `SELECT r.id,a.id agent_id,a.name agent,r.secret_name,r.host,r.method,r.path,r.reason,
              r.created_at,r.expires_at,e.name environment,e.is_production,p.name project
         FROM agent_proxy_requests r
         JOIN agent_connections ac ON ac.id=r.connection_id
         JOIN agents a ON a.id=ac.agent_id
         JOIN environments e ON e.id=r.environment_id
         JOIN projects p ON p.id=e.project_id AND p.org_id=a.org_id
        WHERE r.environment_id=$1 AND r.status='pending' AND r.expires_at>now()
          AND ac.project_id=e.project_id AND (NOT e.is_production OR ac.production)
          AND (r.session_id IS NULL OR EXISTS (SELECT 1 FROM agent_sessions s WHERE s.id=r.session_id
            AND s.agent_id=a.id AND s.ended_at IS NULL AND s.seen_at>now()-interval '60 seconds'))
          AND a.state='active' AND a.expires_at>now()
        ORDER BY r.created_at`, [env]),
    deps.db.query(
      `SELECT r.id,a.id agent_id,a.name agent,r.secret_name,r.host,r.method,r.path,r.outcome,
              r.status_code,r.created_at
         FROM agent_proxy_receipts r
         JOIN agent_connections ac ON ac.id=r.connection_id
         JOIN agents a ON a.id=ac.agent_id
        WHERE r.environment_id=$1 ORDER BY r.created_at DESC LIMIT 50`, [env]),
    deps.db.query(
      `SELECT ac.id connection,a.name agent FROM agent_connections ac
         JOIN agents a ON a.id=ac.agent_id
         JOIN environments e ON e.project_id=ac.project_id AND e.id=$1
         JOIN projects p ON p.id=ac.project_id AND p.org_id=a.org_id
        WHERE a.state='active' AND a.expires_at>now() AND (NOT e.is_production OR ac.production)
        ORDER BY a.name`, [env]),
    deps.db.query(
      "SELECT key_name,(to_jsonb(secrets)->>'proxy_opt_out')::boolean AS proxy_opt_out FROM secrets WHERE environment_id=$1 AND deleted_at IS NULL ORDER BY key_name",
      [env]),
  ]);
  return c.json({
    configured: !!proxyKeys(c),
    policies, pending, receipts, connections,
    secret_names: secrets.map((s: Row) => s.key_name),
    secrets: secrets.map((s: Row) => ({
      name: s.key_name, proxy_opt_out: !!s.proxy_opt_out,
      provider_host: providerFor(s.key_name)?.host ?? null,
    })),
  });
}

// manageProxy answers a card (once/always/deny), revokes a policy, or creates
// one directly. Creating or always-allowing seals the current value to the
// proxy at that moment; rotating the secret later needs a fresh policy.
export async function manageProxy(c: Ctx) {
  const env = param(c, "id"), user = c.get("userId"), deps = c.env.deps;
  const b = await c.req.json().catch(() => null);
  if (!id(env) || !user || c.get("userPermission") || !b) return denied(c);
  try {
    await allow(deps.db, user, env, "manage");
  } catch {
    return denied(c);
  }
  if (!proxyKeys(c))
    return fail(c, 503, "proxy_unavailable",
      "The secret proxy is not configured on this Envi instance (ENVI_PROXY_PRIVATE_KEY).");

  if (b.decision === "opt_out" && secretName(b.secret) && typeof b.opt_out === "boolean") {
    const done = await deps.db.one(
      "UPDATE secrets SET proxy_opt_out=$3 WHERE environment_id=$1 AND key_name=$2 AND deleted_at IS NULL RETURNING id",
      [env, b.secret, b.opt_out]).catch(() => null);
    if (!done) return fail(c, 409, "unavailable",
      "Apply migration 048 before changing proxy opt-out, or check the secret exists.");
    if (b.opt_out)
      await deps.db.exec(
        "DELETE FROM agent_proxy_policies WHERE environment_id=$1 AND secret_name=$2",
        [env, b.secret]);
    return c.json({ ok: true });
  }
  if (b.decision === "revoke" && id(b.id)) {
    const gone = await deps.db.one(
      "DELETE FROM agent_proxy_policies WHERE id=$1 AND environment_id=$2 RETURNING connection_id,secret_name,host",
      [b.id, env],
    );
    if (!gone) return denied(c);
    return c.json({ ok: true });
  }

  if (["once", "always", "deny"].includes(b.decision) && id(b.id)) {
    const r = await deps.db.one(
      `SELECT r.*,ac.agent_id FROM agent_proxy_requests r
         JOIN agent_connections ac ON ac.id=r.connection_id
        WHERE r.id=$1 AND r.environment_id=$2 AND r.status='pending' AND r.expires_at>now()
          AND (r.session_id IS NULL OR EXISTS (SELECT 1 FROM agent_sessions s WHERE s.id=r.session_id AND s.agent_id=ac.agent_id AND s.ended_at IS NULL AND s.seen_at>now()-interval '60 seconds'))
          AND EXISTS (SELECT 1 FROM agents a JOIN environments e ON e.id=r.environment_id
            WHERE a.id=ac.agent_id AND a.state='active' AND a.expires_at>now()
            AND e.project_id=ac.project_id AND (NOT e.is_production OR ac.production))`,
      [b.id, env],
    );
    if (!r) return fail(c, 409, "changed", "This request was already answered or expired. Refresh Secrets.");
    if (b.decision === "deny") {
      await deps.db.exec(
        "UPDATE agent_proxy_requests SET status='denied',decided_by=$2,decided_at=now() WHERE id=$1 AND status='pending'",
        [r.id, user],
      );
      return c.json({ ok: true });
    }
    const sealed = await sealSecret(c, env, r.secret_name).catch(() => null);
    if (!sealed)
      return fail(c, 409, "unavailable", "Unlock the environment and check the secret exists, then retry.");
    if (b.decision === "once") {
      const done = await deps.db.one(
        `UPDATE agent_proxy_requests SET status='approved_once',sealed_value=$2,version_id=$3,
           decided_by=$4,decided_at=now()
          WHERE id=$1 AND status='pending' AND expires_at>now() RETURNING id`,
        [r.id, sealed.sealed, sealed.versionId, user],
      );
      if (!done) return fail(c, 409, "changed", "This request was already answered. Refresh Secrets.");
      return c.json({ ok: true });
    }
    // always: known-provider host gets the provider policy (all methods,
    // provider header); anything else is exactly this host, method and path.
    const provider = providerFor(r.secret_name);
    const wide = provider && provider.host === r.host;
    const envRow = await deps.db.one(
      "SELECT is_production FROM environments WHERE id=$1", [env]);
    return deps.db.transaction(async (tx) => {
      const claimed = await tx.one("SELECT id FROM agent_proxy_requests WHERE id=$1 AND status='pending' AND expires_at>now() FOR UPDATE", [r.id]);
      if (!claimed) return fail(c,409,"changed","Request expired or already answered.");

      await tx.exec(
        `INSERT INTO agent_proxy_policies(connection_id,environment_id,secret_name,sealed_value,version_id,
           host,methods,path_prefix,header_name,header_template,allow_production,source,created_by)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'approved',$12)
         ON CONFLICT(connection_id,environment_id,secret_name,host,path_prefix) DO UPDATE SET
           sealed_value=excluded.sealed_value,version_id=excluded.version_id,
           methods=excluded.methods,allow_production=excluded.allow_production,updated_at=now()`,
        [r.connection_id, env, r.secret_name, sealed.sealed, sealed.versionId,
         r.host, wide ? [...PROXY_METHODS] : [r.method], wide ? "/" : r.path,
         wide ? provider!.headerName : "Authorization",
         wide ? provider!.headerTemplate : "Bearer {secret}",
         !!envRow?.is_production, user],
      );
      await tx.exec(
        "UPDATE agent_proxy_requests SET status='approved_always',decided_by=$2,decided_at=now() WHERE id=$1",
        [r.id, user],
      );
      return c.json({ ok: true });
    });
  }

  // Direct policy creation from the Secrets tab form.
  const methods = Array.isArray(b.methods)
    ? [...new Set(b.methods.filter((m: unknown) => PROXY_METHODS.includes(m as never)))]
    : [];
  if (!id(b.connection) || !secretName(b.secret) || !validHost(b.host) ||
      !methods.length || !validPathPrefix(b.path_prefix ?? "/") ||
      !validHeaderName(b.header_name ?? "Authorization") ||
      !validHeaderTemplate(b.header_template ?? "Bearer {secret}") ||
      (b.rate_per_minute !== undefined &&
        (!Number.isInteger(b.rate_per_minute) || b.rate_per_minute < 1 || b.rate_per_minute > 600)))
    return fail(c, 400, "invalid",
      "Check the agent, secret, host, methods, path prefix and header template.");
  const conn = await deps.db.one(
    `SELECT ac.id FROM agent_connections ac
       JOIN agents a ON a.id=ac.agent_id
       JOIN environments e ON e.project_id=ac.project_id AND e.id=$2
       JOIN projects p ON p.id=ac.project_id AND p.org_id=a.org_id
      WHERE ac.id=$1 AND a.state='active' AND a.expires_at>now()
        AND (NOT e.is_production OR ac.production)`,
    [b.connection, env],
  );
  if (!conn) return denied(c);
  const sealed = await sealSecret(c, env, b.secret).catch(() => null);
  if (!sealed)
    return fail(c, 409, "unavailable", "Unlock the environment and check the secret exists, then retry.");
  const policy = await deps.db.one(
    `INSERT INTO agent_proxy_policies(connection_id,environment_id,secret_name,sealed_value,version_id,
       host,methods,path_prefix,header_name,header_template,rate_per_minute,allow_production,created_by)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     ON CONFLICT(connection_id,environment_id,secret_name,host,path_prefix) DO UPDATE SET
       sealed_value=excluded.sealed_value,version_id=excluded.version_id,methods=excluded.methods,
       header_name=excluded.header_name,header_template=excluded.header_template,
       rate_per_minute=excluded.rate_per_minute,allow_production=excluded.allow_production,
       updated_at=now()
     RETURNING id`,
    [b.connection, env, b.secret, sealed.sealed, sealed.versionId, b.host, methods,
     b.path_prefix ?? "/", b.header_name ?? "Authorization",
     b.header_template ?? "Bearer {secret}", b.rate_per_minute ?? 60,
     b.allow_production === true, user],
  );
  return c.json({ ok: true, id: policy!.id }, 201);
}

// autoProxyPolicies runs after a manager saves secret values: known-provider
// API keys get a default policy per agent connection (production still asks
// first), existing policies get the fresh sealed value, opted-out and
// non-proxyable secrets are untouched. Best-effort: never fails the save.
export async function autoProxyPolicies(c: Ctx, env: string, values: Record<string, string>) {
  const keys = proxyKeys(c);
  if (!keys) return;
  const deps = c.env.deps;
  for (const [name, value] of Object.entries(values)) {
    if (!value || /[\r\n]/.test(value)) continue;
    try {
      const row = await deps.db.one(
        "SELECT (to_jsonb(secrets)->>'proxy_opt_out')::boolean AS proxy_opt_out,current_version_id FROM secrets WHERE environment_id=$1 AND key_name=$2 AND deleted_at IS NULL",
        [env, name]);
      if (!row || row.proxy_opt_out) continue;
      const sealed = Buffer.from(await seal(keys.publicKey,
        new TextEncoder().encode(value), bound(env, name)));
      // Refresh every existing policy so rotation never leaves a stale copy.
      await deps.db.exec(
        "UPDATE agent_proxy_policies SET sealed_value=$3,version_id=$4,updated_at=now() WHERE environment_id=$1 AND secret_name=$2",
        [env, name, sealed, row.current_version_id]);
      const provider = providerFor(name);
      if (!provider) continue;
      const conns = await deps.db.query(
        `SELECT ac.id FROM agent_connections ac
           JOIN agents a ON a.id=ac.agent_id
           JOIN environments e ON e.project_id=ac.project_id AND e.id=$1
           JOIN projects p ON p.id=ac.project_id AND p.org_id=a.org_id
          WHERE a.state='active' AND a.expires_at>now()
            AND (NOT e.is_production OR ac.production)`, [env]);
      for (const conn of conns)
        await deps.db.exec(
          `INSERT INTO agent_proxy_policies(connection_id,environment_id,secret_name,sealed_value,version_id,
             host,methods,path_prefix,header_name,header_template,allow_production,source)
           VALUES($1,$2,$3,$4,$5,$6,$7,'/',$8,$9,false,'auto')
           ON CONFLICT(connection_id,environment_id,secret_name,host,path_prefix) DO NOTHING`,
          [conn.id, env, name, sealed, row.current_version_id, provider.host,
           [...PROXY_METHODS], provider.headerName, provider.headerTemplate]);
    } catch { /* default proxy must never break a secret save */ }
  }
}

// agentProxyRoutes is POST /agent/proxy_routes: the transparent local proxy
// asks which hosts map to which secret names. Names and hosts only.
export async function agentProxyRoutes(c: Ctx, agent: Row, b: Row) {
  if (!id(b.environment)) return fail(c, 400, "invalid", "Send environment");
  const deps = c.env.deps;
  const conn = await deps.db.one(
    "SELECT ac.* FROM agent_connections ac JOIN projects p ON p.id=ac.project_id" +
      " JOIN agents a ON a.id=ac.agent_id AND a.org_id=p.org_id" +
      " JOIN environments e ON e.project_id=p.id AND (NOT e.is_production OR ac.production)" +
      " WHERE p.kind='cloud' AND a.state='active' AND a.expires_at>now() AND a.id=$1 AND e.id=$2",
    [agent.id, b.environment]);
  if (!conn) return denied(c);
  // Deleted secrets drop out; a stale-version policy still routes, so the
  // placeholder is set and the call files a fresh card instead of leaking.
  const policies = await deps.db.query(
    `SELECT pol.secret_name,pol.host,pol.methods,pol.path_prefix,pol.source
       FROM agent_proxy_policies pol
       JOIN secrets s ON s.environment_id=pol.environment_id AND s.key_name=pol.secret_name
        AND s.deleted_at IS NULL
      WHERE pol.connection_id=$1 AND pol.environment_id=$2 ORDER BY pol.host,pol.secret_name`,
    [conn.id, b.environment]);
  const secrets = await deps.db.query(
    `SELECT key_name FROM secrets WHERE environment_id=$1 AND deleted_at IS NULL
       AND NOT COALESCE((to_jsonb(secrets)->>'proxy_opt_out')::boolean,false) AND current_version_id IS NOT NULL ORDER BY key_name`,
    [b.environment]);
  const routes = policies.map((p: Row) => ({
    host: p.host, secret: p.secret_name, methods: p.methods,
    path_prefix: p.path_prefix, source: p.source,
  }));
  // Known providers route even before a policy exists, so the first call
  // files the approval card instead of leaking or failing silently.
  for (const s of secrets) {
    const provider = providerFor(s.key_name);
    if (provider && !routes.some((r: Row) => r.host === provider.host && r.secret === s.key_name))
      routes.push({ host: provider.host, secret: s.key_name,
        methods: [...PROXY_METHODS], path_prefix: "/", source: "provider" });
  }
  return c.json({ routes });
}
