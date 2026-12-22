// Minted credentials turn sealed provider config into short-lived scoped credentials for agents.
import { createHash, createHmac } from "node:crypto";

export type Provider = "github" | "aws";
export type Scope = Record<string, unknown>;

const GITHUB_PERMISSIONS = [
  "contents", "issues", "pull_requests", "actions", "checks", "statuses", "metadata",
];

export function validScope(provider: Provider, scope: unknown): Scope | null {
  if (!scope || typeof scope !== "object" || Array.isArray(scope)) return null;
  const s = scope as Scope;
  if (provider === "github") {
    const repos = s.repositories, perms = s.permissions;
    if (!Array.isArray(repos) || !repos.length || repos.length > 20 ||
        repos.some((r) => typeof r !== "string" || !/^[A-Za-z0-9_.-]{1,100}$/.test(r) || r === "." || r === ".."))
      return null;
    if (!perms || typeof perms !== "object" || Array.isArray(perms)) return null;
    const entries = Object.entries(perms as Scope);
    if (!entries.length || entries.length > GITHUB_PERMISSIONS.length) return null;
    for (const [k, v] of entries) {
      if (!GITHUB_PERMISSIONS.includes(k)) return null;
      if (v !== "read" && v !== "write") return null;
      if (k === "metadata" && v !== "read") return null;
    }
    return { repositories: [...new Set(repos)], permissions: Object.fromEntries(entries) };
  }
  const actions = s.actions, resources = s.resources;
  if (!Array.isArray(actions) || !actions.length || actions.length > 20 ||
      actions.some((a) => typeof a !== "string" ||
        !/^[a-z0-9-]+:[A-Z][A-Za-z0-9]*$/.test(a) ||
        /^(iam|sts|organizations|account):/.test(a)))
    return null;
  if (!Array.isArray(resources) || !resources.length || resources.length > 20 ||
      resources.some((r) => typeof r !== "string" || r.length > 512 ||
        !/^arn:aws[a-z-]*:[a-z0-9-]+:[a-z0-9-]*:([0-9]{12})?:[^\s]+$/.test(r)))
    return null;
  return { actions: [...new Set(actions)], resources: [...new Set(resources)] };
}

export function validConfig(provider: Provider, config: unknown): Scope | null {
  if (!config || typeof config !== "object" || Array.isArray(config)) return null;
  const c = config as Scope;
  if (provider === "github") {
    if (!/^\d{1,20}$/.test(String(c.app_id ?? "")) ||
        !/^\d{1,20}$/.test(String(c.installation_id ?? "")) ||
        typeof c.private_key !== "string" ||
        !c.private_key.includes("BEGIN") || !c.private_key.includes("PRIVATE KEY") ||
        c.private_key.length > 8192)
      return null;
    return { app_id: String(c.app_id), installation_id: String(c.installation_id),
      private_key: c.private_key };
  }
  if (typeof c.access_key_id !== "string" || !/^[A-Z0-9]{16,32}$/.test(c.access_key_id) ||
      typeof c.secret_access_key !== "string" || c.secret_access_key.length < 16 ||
      c.secret_access_key.length > 256 || /[\r\n]/.test(c.secret_access_key) ||
      typeof c.region !== "string" || !/^[a-z]{2}-[a-z]+-\d$/.test(c.region) ||
      typeof c.role_arn !== "string" ||
      !/^arn:aws[a-z-]*:iam::[0-9]{12}:role\/[A-Za-z0-9+=,.@_/-]{1,128}$/.test(c.role_arn))
    return null;
  return { access_key_id: c.access_key_id, secret_access_key: c.secret_access_key,
    region: c.region, role_arn: c.role_arn };
}

// A policy scope is either one flat scope (written directly by a manager, or
// before grants existed) or { grants: [scope, ...] }: the exact scopes a
// person approved one at a time. Grants are never unioned field by field —
// approving s3:GetObject on bucket A and later s3:PutObject on bucket B must
// not silently allow GetObject on B or PutObject on A (the cross-product).
export function policyGrants(policy: Scope): Scope[] {
  return Array.isArray(policy.grants) ? policy.grants as Scope[] : [policy];
}

// scopeWithin is deny-by-default: the whole request must fit inside one
// approved grant — every repo, permission level, action and resource.
export function scopeWithin(provider: Provider, policy: Scope, want: Scope): boolean {
  return policyGrants(policy).some((grant) => {
    if (provider === "github") {
      const repos = grant.repositories as string[];
      if (!Array.isArray(repos) ||
          !(want.repositories as string[]).every((r) => repos.includes(r))) return false;
      const perms = grant.permissions as Scope;
      return !!perms && Object.entries(want.permissions as Scope).every(([k, v]) =>
        perms[k] === "write" || perms[k] === v);
    }
    return Array.isArray(grant.actions) && Array.isArray(grant.resources) &&
      (want.actions as string[]).every((a) => (grant.actions as string[]).includes(a)) &&
      (want.resources as string[]).every((r) => (grant.resources as string[]).includes(r));
  });
}

// mergeScope records an approved scope as its own grant beside the existing
// ones, so "always allow this" widens the policy by exactly what was shown.
export function mergeScope(_provider: Provider, policy: Scope, want: Scope): Scope {
  const grants = policyGrants(policy);
  const key = (scope: Scope) => JSON.stringify(scope);
  if (!grants.some((grant) => key(grant) === key(want))) grants.push(want);
  return { grants };
}

export const scopeHash = (scope: Scope, ttl: number) =>
  createHash("sha256").update(JSON.stringify([scope, ttl])).digest("hex");

const b64url = (data: Uint8Array | string) =>
  Buffer.from(data as never).toString("base64url");

// githubJwt signs an App JWT (RS256) with WebCrypto. The private key may be
// PKCS#8 or PKCS#1 PEM; PKCS#1 is wrapped into PKCS#8 for import.
async function githubJwt(appId: string, pem: string): Promise<string> {
  const body = pem.replace(/-----[^-]+-----/g, "").replace(/\s/g, "");
  let der = Buffer.from(body, "base64");
  if (pem.includes("RSA PRIVATE KEY")) {
    const seq = (tag: number, content: Buffer) => {
      const len = content.length < 128 ? Buffer.from([content.length])
        : Buffer.from([0x81, content.length]);
      return Buffer.concat([Buffer.from([tag]), len, content]);
    };
    const oid = Buffer.from([0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86,
      0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00]);
    der = seq(0x30, Buffer.concat([
      Buffer.from([0x02, 0x01, 0x00]), oid, seq(0x04, der),
    ]));
  }
  const key = await crypto.subtle.importKey(
    "pkcs8", der as BufferSource,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(JSON.stringify({ iat: now - 60, exp: now + 540, iss: appId }));
  const sig = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${head}.${claims}`));
  return `${head}.${claims}.${b64url(new Uint8Array(sig))}`;
}

export type Minted = {
  credential: Scope;
  expiresAt: string;
  sealValue?: string;
};

export async function mintCredential(
  fetchFn: typeof fetch, provider: Provider, config: Scope,
  scope: Scope, ttl: number, sessionName: string,
): Promise<Minted> {
  if (provider === "github") {
    const jwt = await githubJwt(config.app_id as string, config.private_key as string);
    const res = await fetchFn(
      `https://api.github.com/app/installations/${config.installation_id}/access_tokens`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${jwt}`,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
          "User-Agent": "Envi-Agents",
        },
        body: JSON.stringify(scope),
        redirect: "manual",
        signal: AbortSignal.timeout(15000),
      });
    if (!res.ok) throw new Error("github mint failed");
    const data = await res.json() as { token?: string; expires_at?: string };
    if (!data.token || !data.expires_at) throw new Error("github mint failed");
    return {
      credential: { token: data.token },
      expiresAt: data.expires_at,
      sealValue: data.token,
    };
  }
  // AWS STS AssumeRole with a session policy that can only narrow the role.
  const region = config.region as string;
  const host = `sts.${region}.amazonaws.com`;
  const policy = JSON.stringify({ Version: "2012-10-17", Statement: [{
    Effect: "Allow", Action: scope.actions, Resource: scope.resources,
  }] });
  const params = new URLSearchParams({
    Action: "AssumeRole", Version: "2011-06-15",
    RoleArn: config.role_arn as string,
    RoleSessionName: sessionName.slice(0, 64),
    DurationSeconds: String(Math.max(900, ttl)),
    Policy: policy,
  });
  const body = params.toString();
  const now = new Date();
  const stamp = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const date = stamp.slice(0, 8);
  const payloadHash = createHash("sha256").update(body).digest("hex");
  const canonical = ["POST", "/", "",
    `content-type:application/x-www-form-urlencoded\nhost:${host}\nx-amz-date:${stamp}\n`,
    "content-type;host;x-amz-date", payloadHash].join("\n");
  const scopeLine = `${date}/${region}/sts/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", stamp, scopeLine,
    createHash("sha256").update(canonical).digest("hex")].join("\n");
  const hmac = (key: Buffer | string, data: string) =>
    createHmac("sha256", key).update(data).digest();
  const signing = hmac(hmac(hmac(hmac(
    "AWS4" + (config.secret_access_key as string), date), region), "sts"), "aws4_request");
  const signature = createHmac("sha256", signing).update(toSign).digest("hex");
  const res = await fetchFn(`https://${host}/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "X-Amz-Date": stamp,
      Authorization: `AWS4-HMAC-SHA256 Credential=${config.access_key_id}/${scopeLine}, ` +
        `SignedHeaders=content-type;host;x-amz-date, Signature=${signature}`,
    },
    body,
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error("aws mint failed");
  const xml = await res.text();
  const pick = (tag: string) =>
    xml.match(new RegExp(`<${tag}>([^<]+)</${tag}>`))?.[1];
  const accessKeyId = pick("AccessKeyId"), secret = pick("SecretAccessKey"),
    sessionToken = pick("SessionToken"), expiration = pick("Expiration");
  if (!accessKeyId || !secret || !sessionToken || !expiration)
    throw new Error("aws mint failed");
  return {
    credential: {
      access_key_id: accessKeyId, secret_access_key: secret,
      session_token: sessionToken, region,
    },
    expiresAt: expiration,
  };
}

// revokeCredential undoes a mint where the provider allows it. GitHub
// installation tokens can be deleted; AWS session credentials cannot be
// invalidated before expiry, so revocation there is recorded and the short
// TTL is the control. That limit is stated in the UI and docs.
export async function revokeCredential(
  fetchFn: typeof fetch, provider: Provider, value: string | null,
): Promise<void> {
  if (provider !== "github" || !value) return;
  await fetchFn("https://api.github.com/installation/token", {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${value}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "Envi-Agents",
    },
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
  }).catch(() => {});
}
