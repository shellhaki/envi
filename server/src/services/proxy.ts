// Secret proxy policy checks: which upstream requests an agent may make with a secret it never sees.

export const PROXY_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"] as const;

// privateHost reports hosts the proxy must never reach: loopback, private,
// link-local (cloud metadata), and names that only resolve inside a network.
// A public hostname that resolves privately (DNS rebinding) cannot be pinned
// from a Worker; the host allowlist is the control, and this is documented.
export function privateHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!h || h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") ||
      h.endsWith(".internal") || h.endsWith(".intranet") || h.endsWith(".home") ||
      h.endsWith(".corp") || !h.includes("."))
    return true;
  if (h.includes(":")) // IPv6 literal: only public unicast is allowed
    return h === "::1" || h === "::" || h.startsWith("fe8") || h.startsWith("fe9") ||
      h.startsWith("fea") || h.startsWith("feb") || h.startsWith("fc") || h.startsWith("fd") ||
      h.startsWith("ff") || h.startsWith("::ffff:");
  const parts = h.split(".");
  if (parts.length === 4 && parts.every((p) => /^\d{1,3}$/.test(p))) {
    const [a, b] = parts.map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) ||
      (a === 198 && (b === 18 || b === 19)) || (a === 192 && b === 0) ||
      (a === 198 && b === 51) || (a === 203 && b === 0);
  }
  return false;
}

// parseProxyUrl accepts only plain https URLs on port 443 with a public host.
export function parseProxyUrl(raw: unknown): URL | null {
  if (typeof raw !== "string" || !raw || raw.length > 2048) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  if (url.port && url.port !== "443") return null;
  if (privateHost(url.hostname)) return null;
  return url;
}

export const validHost = (host: unknown): host is string =>
  typeof host === "string" && host.length <= 253 &&
  /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(host) &&
  !privateHost(host);

export const validPathPrefix = (path: unknown): path is string =>
  typeof path === "string" && path.startsWith("/") && path.length <= 512 &&
  !path.includes("..") && !/[\s\\]/.test(path);

export const validHeaderName = (name: unknown): name is string =>
  typeof name === "string" && /^[!#$%&'*+\-.^_`|~0-9A-Za-z]{1,64}$/.test(name) &&
  !["host", "content-length", "connection", "cookie"].includes(name.toLowerCase());

// The template carries the secret exactly once, e.g. "Bearer {secret}".
export const validHeaderTemplate = (template: unknown): template is string =>
  typeof template === "string" && template.length <= 128 &&
  template.split("{secret}").length === 2 && !/[\r\n]/.test(template);

// pathMatches is prefix matching on a path boundary, so /v1/charges does not
// quietly allow /v1/charges-evil unless the prefix itself ends in a slash.
export function pathMatches(prefix: string, path: string): boolean {
  if (prefix === "/") return true;
  if (path === prefix) return true;
  return path.startsWith(prefix.endsWith("/") ? prefix : prefix + "/");
}

// Known API-key providers: a filled secret with one of these names is
// proxyable by default to exactly one host with a known auth header. The
// manager can opt a secret out; production still asks the first time.
export type ProxyProvider = { host: string; headerName: string; headerTemplate: string };
const PROVIDERS: [RegExp, ProxyProvider][] = [
  [/(^|_)OPENAI(_|$)/, { host: "api.openai.com", headerName: "Authorization", headerTemplate: "Bearer {secret}" }],
  [/(^|_)ANTHROPIC(_|$)/, { host: "api.anthropic.com", headerName: "x-api-key", headerTemplate: "{secret}" }],
  [/(^|_)STRIPE(_|$)/, { host: "api.stripe.com", headerName: "Authorization", headerTemplate: "Bearer {secret}" }],
  [/(^|_)GITHUB(_|$)/, { host: "api.github.com", headerName: "Authorization", headerTemplate: "Bearer {secret}" }],
  [/(^|_)RESEND(_|$)/, { host: "api.resend.com", headerName: "Authorization", headerTemplate: "Bearer {secret}" }],
  [/(^|_)SENDGRID(_|$)/, { host: "api.sendgrid.com", headerName: "Authorization", headerTemplate: "Bearer {secret}" }],
  [/(^|_)GROQ(_|$)/, { host: "api.groq.com", headerName: "Authorization", headerTemplate: "Bearer {secret}" }],
  [/(^|_)MISTRAL(_|$)/, { host: "api.mistral.ai", headerName: "Authorization", headerTemplate: "Bearer {secret}" }],
  [/(^|_)TOGETHER(_|$)/, { host: "api.together.xyz", headerName: "Authorization", headerTemplate: "Bearer {secret}" }],
  [/(^|_)LINEAR(_|$)/, { host: "api.linear.app", headerName: "Authorization", headerTemplate: "{secret}" }],
  [/(^|_)NOTION(_|$)/, { host: "api.notion.com", headerName: "Authorization", headerTemplate: "Bearer {secret}" }],
  [/(^|_)SLACK(_|$)/, { host: "slack.com", headerName: "Authorization", headerTemplate: "Bearer {secret}" }],
];

// Non-proxyable secrets stay on the approved-task flow: connection strings,
// passwords, signing material and URLs are not HTTP header credentials.
const NON_PROXYABLE = /(DATABASE|_URL$|_URI$|PASSWORD|PASSWD|PRIVATE_KEY|SIGNING|WEBHOOK|_DSN$|CONNECTION|CERTIFICATE|_PEM$)/;

export function providerFor(secretName: string): ProxyProvider | null {
  const name = secretName.toUpperCase();
  if (NON_PROXYABLE.test(name)) return null;
  if (!/(API_KEY|SECRET|TOKEN|_KEY$|ACCESS_KEY)/.test(name)) return null;
  for (const [pattern, provider] of PROVIDERS)
    if (pattern.test(name)) return provider;
  return null;
}

export const proxyableName = (secretName: string): boolean =>
  !NON_PROXYABLE.test(secretName.toUpperCase()) &&
  /(API_KEY|SECRET|TOKEN|_KEY$|ACCESS_KEY)/.test(secretName.toUpperCase());
