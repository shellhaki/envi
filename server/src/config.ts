export type Mode = "self-hosted" | "hosted";

export type Config = {
  databaseUrl: string;
  redisUrl: string;
  upstashUrl: string;
  upstashToken: string;
  encryptionKey: string;
  resendApiKey: string;
  resendFrom: string;
  port: number;
  host: string;
  webUrl: string;
  vaultUrl?: string;
  docsUrl: string;
  environment: string;
  agentEndpoints?: string[];
  admins: string[];
  mode: Mode;
  // usersFile turns on password sign-in with the users kept in this file (a self-hosted instance).
  usersFile: string;
  // masterKeyRetired (ENVI_MASTER_KEY=retired): after cutover every value is under a data key, and the
  // server runs without ENVI_ENCRYPTION_KEY.
  masterKeyRetired: boolean;
  // preloginSecret makes the stable made-up salts for unknown emails. Falls back to the encryption key.
  preloginSecret: string;
  // fileKeySecret (ENVI_FILE_KEY_SECRET) locks local projects' file keys. Used for nothing else, so the
  // other secrets can change without losing them.
  fileKeySecret: string;
  currency: "NGN" | "USD";
  paystack: { secretKey: string; webhookSecret: string; returnUrl: string };
  // github turns on "Continue with GitHub" when both are set. The callback is always webUrl + /auth/callback.
  github: { clientId: string; secret: string };
  // enviAuth hands sign-in to Envi Auth when url, clientSecret and handoffKey are all set. handoffKey is the
  // X25519 private key (32 bytes, base64url) browsers seal encryption keys to.
  enviAuth: { url: string; apiUrl: string; clientId: string; clientSecret: string; handoffKey: string };
  vercel?: { clientId: string; secret: string; slug: string; syncKey: string; dashboardTeam: string; redirectUrl?: string };
};

type Env = Record<string, string | undefined>;

// setting reads a variable, dropping surrounding spaces and one pair of matching quotes.
export function setting(env: Env, name: string): string {
  let value = (env[name] ?? "").trim();
  const quote = value[0];
  if (value.length >= 2 && (quote === '"' || quote === "'") && value.at(-1) === quote) {
    value = value.slice(1, -1).trim();
  }
  return value;
}

export function loadConfig(env: Env): Config {
  const webUrl = setting(env, "ENVI_WEB_URL") || "http://localhost:3000";
  const mode = setting(env, "ENVI_MODE").toLowerCase() === "hosted" ? "hosted" : "self-hosted";
  const currency = setting(env, "ENVI_CURRENCY").toUpperCase() === "USD" ? "USD" : "NGN";
  return {
    databaseUrl: setting(env, "DATABASE_URL"),
    redisUrl: setting(env, "REDIS_URL"),
    upstashUrl: setting(env, "UPSTASH_REDIS_REST_URL"),
    upstashToken: setting(env, "UPSTASH_REDIS_REST_TOKEN"),
    encryptionKey: env.ENVI_ENCRYPTION_KEY ?? "",
    resendApiKey: setting(env, "RESEND_API_KEY"),
    resendFrom: setting(env, "RESEND_FROM"),
    port: Number(setting(env, "ENVI_API_PORT") || 8080),
    host: setting(env, "ENVI_API_HOST") || "0.0.0.0",
    webUrl,
    vaultUrl: setting(env, "ENVI_VAULT_URL") || undefined,
    docsUrl: setting(env, "ENVI_DOCS_URL") || defaultDocsUrl(webUrl),
    environment: setting(env, "ENVIRONMENT"),
    agentEndpoints: setting(env, "ENVI_AGENT_ENDPOINTS").split(",").map(s => s.trim()).filter(s => {
      if (!URL.canParse(s)) return false;
      const u = new URL(s);
      return u.protocol === "https:" && !u.username && !u.password && !u.search && !u.hash && !u.port;
    }),
    admins: setting(env, "ENVI_ADMINS").split(",").map(normaliseEmail).filter(Boolean),
    mode,
    usersFile: setting(env, "ENVI_USERS_FILE"),
    masterKeyRetired: setting(env, "ENVI_MASTER_KEY").toLowerCase() === "retired",
    preloginSecret: setting(env, "ENVI_PRELOGIN_SECRET"),
    fileKeySecret: setting(env, "ENVI_FILE_KEY_SECRET"),
    currency,
    paystack: {
      secretKey: setting(env, "PAYSTACK_SECRET_KEY"),
      webhookSecret: setting(env, "PAYSTACK_WEBHOOK_SECRET"),
      returnUrl: setting(env, "PAYSTACK_RETURN_URL"),
    },
    vercel: {
      clientId: setting(env, "VERCEL_CLIENT_ID"),
      secret: setting(env, "VERCEL_CLIENT_SECRET"),
      slug: setting(env, "VERCEL_INTEGRATION_SLUG"),
      syncKey: setting(env, "ENVI_VERCEL_SYNC_KEY"),
      dashboardTeam: setting(env, "VERCEL_DASHBOARD_TEAM"),
      redirectUrl: setting(env, "VERCEL_REDIRECT_URL") || undefined,
    },
    enviAuth: {
      url: setting(env, "ENVI_AUTH_URL").replace(/\/+$/, ""),
      apiUrl: setting(env, "ENVI_AUTH_API_URL").replace(/\/+$/, ""),
      clientId: setting(env, "ENVI_AUTH_CLIENT_ID") || "secrets",
      clientSecret: setting(env, "ENVI_AUTH_CLIENT_SECRET"),
      handoffKey: setting(env, "ENVI_AUTH_HANDOFF_KEY"),
    },
    github: {
      clientId: setting(env, "GITHUB_CLIENT_ID"),
      secret: setting(env, "GITHUB_CLIENT_SECRET"),
    },
  };
}

// readConfig loads the config and throws the first problem that stops the server starting.
export function readConfig(env: Env): Config {
  const c = loadConfig(env);
  if (!c.databaseUrl) throw new Error("DATABASE_URL is required");
  if (!c.redisUrl && !(c.upstashUrl && c.upstashToken)) {
    throw new Error("REDIS_URL (or UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN) is required");
  }
  if (!c.usersFile && (!c.resendApiKey || !c.resendFrom)) throw new Error("RESEND_API_KEY and RESEND_FROM are required");
  if (c.fileKeySecret && c.fileKeySecret.length < 32) throw new Error("ENVI_FILE_KEY_SECRET must be at least 32 characters");
  if (c.masterKeyRetired) {
    if (c.preloginSecret.length < 32) throw new Error("ENVI_MASTER_KEY=retired needs ENVI_PRELOGIN_SECRET (at least 32 characters)");
    // Ignored rather than refused, so the key can be deleted after this is set, with no moment the API
    // can't start.
    if (c.encryptionKey) {
      console.warn("WARNING: ENVI_MASTER_KEY=retired, so ENVI_ENCRYPTION_KEY is ignored; delete it");
      c.encryptionKey = "";
    }
  } else if (new TextEncoder().encode(c.encryptionKey).length !== 32) {
    throw new Error("ENVI_ENCRYPTION_KEY must be exactly 32 bytes");
  }
  if (isDeployed(c) && isLocalUrl(c.webUrl)) {
    throw new Error(
      `ENVI_WEB_URL must be set to the public dashboard URL when ENVIRONMENT is set (got ${c.webUrl}); invitation and device-approval links are built from it`,
    );
  }
  return c;
}

export function isDeployed(c: Config): boolean {
  return !["", "development", "dev", "local", "test"].includes(c.environment.trim().toLowerCase());
}

// isLocalUrl reports an address only this machine can reach.
export function isLocalUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return false;
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "") return url.protocol === "postgres:" || url.protocol === "postgresql:";
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  return host === "::1" || host === "::" || host === "0.0.0.0" || host.startsWith("127.");
}

export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

function defaultDocsUrl(webUrl: string): string {
  if (webUrl.includes("envisecrets.com")) return "https://docs.envisecrets.com";
  return webUrl.replace(/\/+$/, "") + "/docs";
}
