import { open, publicKeyOf, seal } from "../envelope";
import type { Row } from "../db";
import { fail, param, type Ctx } from "../http";
import { allow } from "../services/access";
import {
  mergeScope, mintCredential, revokeCredential, scopeHash, scopeWithin,
  validConfig, validScope, type Provider, type Scope,
} from "../services/minted";
import { taskApprovalEmail } from "../emails/taskApproval";

const denied = (c: Ctx) => fail(c, 403, "forbidden", "Connection unavailable");
const id = (v: unknown) => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);
const credName = (v: unknown) =>
  typeof v === "string" && /^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(v);
const bound = (env: string, provider: string, name: string) =>
  `mint|${env}|${provider}|${name}`;

// mintKeys reuses the proxy server key: provider config and minted GitHub
// tokens are sealed to it, so neither is stored in plaintext. Opting a
// provider in is the explicit trade, stated in the UI and docs.
function mintKeys(c: Ctx) {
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

async function receipt(c: Ctx, conn: string, env: string, provider: string,
  name: string, sc: Scope, outcome: string) {
  await c.env.deps.db.exec(
    `INSERT INTO agent_mint_receipts(connection_id,environment_id,provider,name,scope,outcome)
     VALUES($1,$2,$3,$4,$5,$6)`,
    [conn, env, provider, name, JSON.stringify(sc), outcome],
  ).catch(() => {});
}

async function doMint(c: Ctx, agent: Row, conn: Row, policy: Row,
  env: string, provider: Provider, name: string, sc: Scope, ttl: number) {
  const deps = c.env.deps;
  const keys = mintKeys(c)!;
  const config = JSON.parse(new TextDecoder().decode(
    await open(keys.privateKey, policy.sealed_config, bound(env, provider, name)))) as Scope;
  const minted = await mintCredential(
    deps.fetchFn ?? fetch, provider, config, sc, ttl,
    `envi-${agent.id}`.replace(/[^A-Za-z0-9+=,.@_-]/g, "-"));
  const sealed = minted.sealValue
    ? Buffer.from(await seal(keys.publicKey,
        new TextEncoder().encode(minted.sealValue), bound(env, provider, name)))
    : null;
  const row = await deps.db.one(
    `INSERT INTO agent_mints(policy_id,connection_id,environment_id,provider,name,scope,sealed_value,expires_at)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [policy.id, conn.id, env, provider, name, JSON.stringify(sc), sealed, minted.expiresAt],
  );
  await receipt(c, conn.id, env, provider, name, sc, "minted");
  await deps.db.exec(
    "INSERT INTO agent_events(agent_id,action,target) VALUES($1,'mint',$2)",
    [agent.id, `${env}/${provider}/${name}`],
  ).catch(() => {});
  return c.json({
    id: row!.id, provider, name, scope: sc,
    credential: minted.credential, expires_at: minted.expiresAt,
  });
}

// agentMint is POST /agent/mint: the agent asks for a short-lived scoped
// credential. Policy allows it silently; crossing scope or production files
// a card in Secrets. The credential returns once, to the agent only.
export async function agentMint(c: Ctx, agent: Row, b: Row) {
  const deps = c.env.deps;
  const provider = b.provider as Provider;
  if (!id(b.environment) || !credName(b.name) ||
      !["github", "aws"].includes(provider) ||
      !Number.isInteger(b.ttl_seconds) || b.ttl_seconds < 60 || b.ttl_seconds > 3600 ||
      (provider === "aws" && b.ttl_seconds < 900))
    return fail(c, 400, "invalid",
      "Send environment, provider (github or aws), name, scope and ttl_seconds (60-3600, aws at least 900).");
  const sc = validScope(provider, b.scope);
  if (!sc)
    return fail(c, 400, "invalid_scope",
      "Scope is deny-by-default: github needs repositories and read/write permissions; aws needs non-wildcard actions and resource ARNs.");
  if (!mintKeys(c))
    return fail(c, 503, "mint_unavailable", "Minted credentials are not configured on this Envi instance.");
  const env = b.environment, name = b.name, ttl = b.ttl_seconds as number;
  const conn = await deps.db.one(
    "SELECT ac.*,e.is_production,e.name environment,p.name project,p.id project_id" +
      scope + " AND a.id=$1 AND e.id=$2",
    [agent.id, env],
  );
  if (!conn) return denied(c);
  const policy = await deps.db.one(
    `SELECT * FROM agent_mint_policies WHERE connection_id=$1 AND environment_id=$2
      AND provider=$3 AND name=$4`,
    [conn.id, env, provider, name],
  );
  if (!policy)
    return fail(c, 403, "mint_not_configured",
      `No ${provider} mint policy named ${name} exists for this agent. Ask a manager to add one in Secrets.`);
  if (ttl > policy.max_ttl_seconds)
    return fail(c, 400, "invalid_ttl",
      `This policy caps minted credentials at ${policy.max_ttl_seconds} seconds.`);

  const within = scopeWithin(provider, policy.scope, sc);
  const prodOk = !conn.is_production || policy.allow_production;
  if (within && prodOk) {
    const recent = await deps.db.one(
      `SELECT count(*)::int AS n FROM agent_mint_receipts
        WHERE connection_id=$1 AND outcome='minted' AND created_at>now()-interval '1 minute'`,
      [conn.id],
    );
    if (recent!.n >= policy.rate_per_minute) {
      await receipt(c, conn.id, env, provider, name, sc, "rate_limited");
      return fail(c, 429, "limited", "Mint rate limit reached for this policy. Try again in a minute.");
    }
    try {
      return await doMint(c, agent, conn, policy, env, provider, name, sc, ttl);
    } catch {
      await receipt(c, conn.id, env, provider, name, sc, "error");
      return fail(c, 502, "provider_error", "The provider refused to mint. Check the policy config in Secrets.");
    }
  }

  const reason = within ? "production" : "scope";
  const hash = scopeHash(sc, ttl);
  await deps.db.exec(
    `UPDATE agent_mint_requests SET status='expired'
      WHERE connection_id=$1 AND environment_id=$2 AND status IN ('pending','approved_once')
        AND (expires_at<=now() OR session_id IN (SELECT id FROM agent_sessions WHERE ended_at IS NOT NULL OR seen_at<=now()-interval '60 seconds'))`,
    [conn.id, env],
  );
  let openReq = await deps.db.one(
    `SELECT * FROM agent_mint_requests WHERE connection_id=$1 AND environment_id=$2
      AND provider=$3 AND name=$4 AND scope_hash=$5
      AND status IN ('pending','approved_once','denied')
      ORDER BY created_at DESC LIMIT 1`,
    [conn.id, env, provider, name, hash],
  );
  if (openReq?.status === "approved_once") {
    const claimed = await deps.db.one(
      "UPDATE agent_mint_requests SET status='consumed' WHERE id=$1 AND status='approved_once' AND expires_at>now() AND session_id IS NOT DISTINCT FROM $2::uuid RETURNING id",
      [openReq.id,c.req.header("X-Envi-Session") ?? null],
    );
    if (!claimed)
      return fail(c, 403, "mint_approval_required", "That approval was already used. Ask again.");
    try {
      return await doMint(c, agent, conn, policy, env, provider, name, sc, ttl);
    } catch {
      await receipt(c, conn.id, env, provider, name, sc, "error");
      return fail(c, 502, "provider_error", "The provider refused to mint. Check the policy config in Secrets.");
    }
  }
  if (openReq?.status === "denied") {
    await receipt(c, conn.id, env, provider, name, sc, "denied");
    return c.json({ error: "mint_denied",
      message: "A person denied this exact mint request. Change the scope or ask them to reconsider in Secrets.",
      approval: { id: openReq.id, status: "denied", reason: openReq.reason } }, 403);
  }
  if (!openReq) {
    const recent = await deps.db.one(
      "SELECT count(*)::int AS n FROM agent_mint_requests WHERE connection_id=$1 AND created_at>now()-interval '1 hour'",
      [conn.id],
    );
    if (recent!.n >= 20)
      return fail(c, 429, "limited", "Too many mint approval requests recently. Answer the pending cards in Secrets first.");
    openReq = await deps.db.one(
      `INSERT INTO agent_mint_requests(policy_id,connection_id,environment_id,provider,name,scope,scope_hash,ttl_seconds,reason,session_id)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (connection_id,environment_id,provider,name,scope_hash)
         WHERE status IN ('pending','approved_once','denied') DO NOTHING
       RETURNING *`,
      [policy.id, conn.id, env, provider, name, JSON.stringify(sc), hash, ttl, reason, c.req.header("X-Envi-Session") ?? null],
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
          m.email, agent.name, `mint ${provider} ${name} (${ttl}s)`,
          conn.project, conn.environment, [name], reason, deps.config.webUrl,
        ))).catch(() => 0),
      );
    }
  }
  await receipt(c, conn.id, env, provider, name, sc, "pending");
  return c.json({ error: "mint_approval_required",
    message: `Waiting for a person to allow ${agent.name} to mint ${provider} ${name} in Secrets.`,
    approval: { id: openReq?.id, status: "pending", reason } }, 403);
}

// listMinted returns policies, pending cards, active mints and receipts.
// Names and scopes only; provider config and credential values never leave.
export async function listMinted(c: Ctx) {
  const env = param(c, "id"), user = c.get("userId"), deps = c.env.deps;
  if (!id(env) || !user || c.get("userPermission")) return denied(c);
  try {
    await allow(deps.db, user, env, "write");
  } catch {
    return denied(c);
  }
  const [policies, pending, mints, receipts, connections] = await Promise.all([
    deps.db.query(
      `SELECT pol.id,a.name agent,pol.provider,pol.name,pol.scope,pol.max_ttl_seconds,
              pol.allow_production,pol.rate_per_minute,pol.created_at,e.is_production
         FROM agent_mint_policies pol
         JOIN agent_connections ac ON ac.id=pol.connection_id
         JOIN agents a ON a.id=ac.agent_id
         JOIN environments e ON e.id=pol.environment_id
        WHERE pol.environment_id=$1 ORDER BY pol.provider,pol.name`, [env]),
    deps.db.query(
      `SELECT r.id,a.id agent_id,a.name agent,r.provider,r.name,r.scope,r.ttl_seconds,r.reason,
              r.created_at,r.expires_at,e.name environment,e.is_production,p.name project
         FROM agent_mint_requests r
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
      `SELECT m.id,a.name agent,m.provider,m.name,m.scope,m.expires_at,m.revoked_at,m.created_at
         FROM agent_mints m
         JOIN agent_connections ac ON ac.id=m.connection_id
         JOIN agents a ON a.id=ac.agent_id
        WHERE m.environment_id=$1 ORDER BY m.created_at DESC LIMIT 50`, [env]),
    deps.db.query(
      `SELECT r.id,a.id agent_id,a.name agent,r.provider,r.name,r.scope,r.outcome,r.created_at
         FROM agent_mint_receipts r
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
  ]);
  return c.json({ configured: !!mintKeys(c), policies, pending, mints, receipts, connections });
}

// manageMinted answers a card, revokes a policy or an active mint, or
// creates a policy. Creating seals the provider config to the server key.
export async function manageMinted(c: Ctx) {
  const env = param(c, "id"), user = c.get("userId"), deps = c.env.deps;
  const b = await c.req.json().catch(() => null);
  if (!id(env) || !user || c.get("userPermission") || !b) return denied(c);
  try {
    await allow(deps.db, user, env, "manage");
  } catch {
    return denied(c);
  }
  const keys = mintKeys(c);
  if (!keys)
    return fail(c, 503, "mint_unavailable",
      "Minted credentials are not configured on this Envi instance (ENVI_PROXY_PRIVATE_KEY).");

  if (b.decision === "revoke" && id(b.id)) {
    const gone = await deps.db.one(
      "DELETE FROM agent_mint_policies WHERE id=$1 AND environment_id=$2 RETURNING id",
      [b.id, env],
    );
    if (!gone) return denied(c);
    return c.json({ ok: true });
  }
  if (b.decision === "revoke_mint" && id(b.id)) {
    const mint = await deps.db.one(
      `UPDATE agent_mints SET revoked_at=now()
        WHERE id=$1 AND environment_id=$2 AND revoked_at IS NULL
        RETURNING connection_id,provider,name,scope,sealed_value`,
      [b.id, env],
    );
    if (!mint) return denied(c);
    let value: string | null = null;
    if (mint.sealed_value) {
      value = await open(
        keys.privateKey, mint.sealed_value, bound(env, mint.provider, mint.name))
        .then((b) => new TextDecoder().decode(b)).catch(() => null);
    }
    await revokeCredential(deps.fetchFn ?? fetch, mint.provider, value);
    await receipt(c, mint.connection_id, env, mint.provider, mint.name, mint.scope, "revoked");
    return c.json({ ok: true });
  }
  if (["once", "always", "deny"].includes(b.decision) && id(b.id)) {
    const r = await deps.db.one(
      `SELECT r.* FROM agent_mint_requests r JOIN agent_connections ac ON ac.id=r.connection_id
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
        "UPDATE agent_mint_requests SET status='denied',decided_by=$2,decided_at=now() WHERE id=$1 AND status='pending'",
        [r.id, user],
      );
      return c.json({ ok: true });
    }
    if (b.decision === "once") {
      const done = await deps.db.one(
        `UPDATE agent_mint_requests SET status='approved_once',decided_by=$2,decided_at=now()
          WHERE id=$1 AND status='pending' AND expires_at>now() RETURNING id`,
        [r.id, user],
      );
      if (!done) return fail(c, 409, "changed", "This request was already answered. Refresh Secrets.");
      return c.json({ ok: true });
    }
    // always: widen the policy to cover exactly this scope, and production
    // when the card was a production crossing.
    const policy = await deps.db.one(
      "SELECT * FROM agent_mint_policies WHERE id=$1", [r.policy_id]);
    if (!policy) return denied(c);
    const envRow = await deps.db.one(
      "SELECT is_production FROM environments WHERE id=$1", [env]);
    return deps.db.transaction(async (tx) => {
      const claimed = await tx.one("SELECT id FROM agent_mint_requests WHERE id=$1 AND status='pending' AND expires_at>now() FOR UPDATE", [r.id]);
      if (!claimed) return fail(c,409,"changed","Request expired or already answered.");

      await tx.exec(
        `UPDATE agent_mint_policies SET scope=$2,
           allow_production=allow_production OR $3,updated_at=now() WHERE id=$1`,
        [policy.id, JSON.stringify(mergeScope(r.provider, policy.scope, r.scope)),
         !!envRow?.is_production],
      );
      await tx.exec(
        "UPDATE agent_mint_requests SET status='approved_always',decided_by=$2,decided_at=now() WHERE id=$1",
        [r.id, user],
      );
      return c.json({ ok: true });
    });
  }

  // Direct policy creation from the Secrets tab form.
  const provider = b.provider as Provider;
  const sc = ["github", "aws"].includes(provider) ? validScope(provider, b.scope) : null;
  const config = sc ? validConfig(provider, b.config) : null;
  if (!id(b.connection) || !credName(b.name) || !sc || !config ||
      (b.max_ttl_seconds !== undefined &&
        (!Number.isInteger(b.max_ttl_seconds) || b.max_ttl_seconds < 60 || b.max_ttl_seconds > 3600)) ||
      (provider === "aws" && (b.max_ttl_seconds ?? 3600) < 900))
    return fail(c, 400, "invalid",
      "Check the agent, provider, name, config and scope. Scope is deny-by-default; no wildcards.");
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
  const sealed = Buffer.from(await seal(keys.publicKey,
    new TextEncoder().encode(JSON.stringify(config)), bound(env, provider, b.name)));
  const policy = await deps.db.one(
    `INSERT INTO agent_mint_policies(connection_id,environment_id,provider,name,sealed_config,scope,
       max_ttl_seconds,allow_production,created_by)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT(connection_id,environment_id,provider,name) DO UPDATE SET
       sealed_config=excluded.sealed_config,scope=excluded.scope,
       max_ttl_seconds=excluded.max_ttl_seconds,
       allow_production=excluded.allow_production,updated_at=now()
     RETURNING id`,
    [b.connection, env, provider, b.name, sealed, JSON.stringify(sc),
     b.max_ttl_seconds ?? 3600, b.allow_production === true, user],
  );
  return c.json({ ok: true, id: policy!.id }, 201);
}
