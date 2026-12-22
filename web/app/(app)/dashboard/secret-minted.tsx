"use client";
import { list } from "./resource";
import { useConfirmation } from "@/components/confirmation";
import { useNotify } from "@/components/toast";
import { useState, useEffect } from "react";
import { ShieldCheck } from "@/components/icons";
import styles from "./requests.module.css";

type Policy = {
  id: string; agent: string; provider: string; name: string;
  scope: Record<string, unknown>; max_ttl_seconds: number;
  allow_production: boolean;
};
type Card = {
  id: string; agent: string; provider: string; name: string;
  scope: Record<string, unknown>; ttl_seconds: number; reason?: string;
  environment?: string; is_production?: boolean; project?: string;
};
type Mint = {
  id: string; agent: string; provider: string; name: string;
  scope: Record<string, unknown>; expires_at: string;
  revoked_at?: string; created_at: string;
};
type Receipt = {
  id: string; agent: string; provider: string; name: string;
  outcome: string; created_at: string;
};
type Data = {
  configured: boolean; policies: Policy[]; pending: Card[];
  mints: Mint[]; receipts: Receipt[];
  connections: { connection: string; agent: string }[];
};
type Props = {
  env: string;
  api: <T>(url: string, init?: RequestInit) => Promise<T>;
};

const scopeText = (scope: Record<string, unknown>) =>
  Object.entries(scope)
    .map(([k, v]) => `${k}: ${Array.isArray(v)
      ? v.join(", ")
      : Object.entries(v as Record<string, unknown>)
          .map(([a, b]) => `${a} ${b}`).join(", ")}`)
    .join(" · ");

// SecretMinted is the Secrets-tab home of minted credentials: pending cards,
// policies, active mints and receipts. Provider config is sealed to the
// server key on opt-in; the agent only ever receives a short-lived scoped
// credential, and lists carry names and scopes, never values.
export default function SecretMinted({ env, api }: Props) {
  const ask = useConfirmation();
  const notify = useNotify();
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    connection: "", provider: "github", name: "GITHUB_TOKEN",
    app_id: "", installation_id: "", private_key: "",
    access_key_id: "", secret_access_key: "", region: "eu-west-1", role_arn: "",
    repositories: "", permissions: "contents:read",
    actions: "s3:GetObject", resources: "",
    max_ttl_seconds: 3600, allow_production: false,
  });
  const url = "/environments/" + env + "/minted";

  useEffect(() => {
    let active = true;
    const refresh = () => {
      if (document.hidden) return;
      api<Data>(url)
        .then((d) => { if (active) setData(d); })
        .catch(() => {});
    };
    refresh();
    const timer = setInterval(refresh, 15000);
    return () => { active = false; clearInterval(timer); };
  }, [api, url]);

  async function post(body: object, done: string) {
    setBusy("post");
    try {
      await api(url, { method: "POST", body: JSON.stringify(body) });
      notify(done);
      setData(await api<Data>(url));
      return true;
    } catch (e) {
      notify((e as Error).message || "Request failed", "error");
      return false;
    } finally {
      setBusy("");
    }
  }

  async function decide(card: Card, decision: "once" | "always" | "deny") {
    if (decision === "deny" && !await ask({
      title: `Deny ${card.agent} minting ${card.provider} ${card.name}?`,
      description: "This exact scope will be refused without asking again.",
      action: "Deny request", tone: "danger",
    })) return;
    if (decision === "always" && !await ask({
      title: `Always allow ${card.agent} to mint this scope?`,
      description: "The policy widens to cover exactly this scope. Credentials stay short-lived and scoped.",
      action: "Always allow", tone: "warning",
    })) return;
    await post({ id: card.id, decision },
      decision === "once" ? "Allowed once" : decision === "always" ? "Policy widened" : "Request denied");
  }

  if (!data) return null;
  const { policies, pending, mints, receipts, connections } = data;
  if (!data.configured && !pending.length && !policies.length) return null;
  const active = mints.filter((m) => !m.revoked_at && new Date(m.expires_at) > new Date());

  return (
    <section className={styles.requests} aria-label="Minted credentials">
      <header>
        <ShieldCheck />
        <strong>Minted credentials</strong>
        <span>Short-lived scoped credentials instead of long-lived keys</span>
      </header>
      {!data.configured && (
        <p className={styles.proxyNote}>
          Minted credentials are not configured on this instance yet (ENVI_PROXY_PRIVATE_KEY).
        </p>
      )}
      {pending.map((card) => (
        <article key={card.id} className={styles.taskCard} aria-label={`Mint request from ${card.agent}`}>
          <div className={styles.taskHead}>
            <strong>
              Allow {card.agent} to mint <code>{card.provider} {card.name}</code>?
            </strong>
            {card.is_production && <span className="badge prod">Production</span>}
          </div>
          <p>
            {card.project && <>{card.project} · {card.environment} · </>}
            {scopeText(card.scope)} · expires in {Math.round(card.ttl_seconds / 60)} min
          </p>
          <p className={styles.taskReason}>
            {card.reason === "production"
              ? "Production mints need a policy that explicitly allows production."
              : "This scope is outside the mint policy for this agent."}
          </p>
          <div className={styles.taskActions}>
            <button type="button" className="button accent" disabled={!!busy}
              onClick={() => decide(card, "once")}>Allow once</button>
            <button type="button" className="button secondary" disabled={!!busy}
              onClick={() => decide(card, "always")}>Always allow this</button>
            <button type="button" className="button ghost danger-text" disabled={!!busy}
              onClick={() => decide(card, "deny")}>Deny</button>
          </div>
        </article>
      ))}
      {policies.length > 0 && (
        <div className={styles.allowedList}>
          <span>Mint policies</span>
          {policies.map((p) => (
            <div key={p.id} className={styles.allowedRow}>
              <code>{p.provider} {p.name}</code>
              <span>
                {p.agent} · {scopeText(p.scope)} · max {Math.round(p.max_ttl_seconds / 60)} min
                {p.allow_production ? " · production allowed" : ""}
              </span>
              <button type="button" className="button ghost danger-text" disabled={!!busy}
                onClick={async () => {
                  if (await ask({
                    title: `Revoke the ${p.provider} mint policy ${p.name}?`,
                    description: `${p.agent} will no longer be able to mint this credential. Active mints expire on their own.`,
                    action: "Revoke policy", tone: "danger",
                  })) await post({ id: p.id, decision: "revoke" }, "Policy revoked");
                }}>
                Revoke
              </button>
            </div>
          ))}
        </div>
      )}
      {active.length > 0 && (
        <div className={styles.allowedList}>
          <span>Active mints</span>
          {active.map((m) => (
            <div key={m.id} className={styles.allowedRow}>
              <code>{m.provider} {m.name}</code>
              <span>
                {m.agent} · expires {new Date(m.expires_at).toLocaleString()}
                {m.provider === "aws" ? " · AWS sessions cannot be invalidated early; expiry is the control" : ""}
              </span>
              <button type="button" className="button ghost danger-text" disabled={!!busy}
                onClick={async () => {
                  if (await ask({
                    title: `Revoke this ${m.provider} credential?`,
                    description: m.provider === "github"
                      ? "GitHub deletes the token immediately."
                      : "Recorded here; AWS session credentials stay valid until they expire.",
                    action: "Revoke mint", tone: "danger",
                  })) await post({ id: m.id, decision: "revoke_mint" }, "Mint revoked");
                }}>
                Revoke
              </button>
            </div>
          ))}
        </div>
      )}
      {data.configured && connections.length > 0 && (
        <div className={styles.allowedList}>
          {!showForm ? (
            <button type="button" className="button secondary" disabled={!!busy}
              onClick={() => {
                setForm((f) => ({ ...f, connection: f.connection || connections[0].connection }));
                setShowForm(true);
              }}>
              Add mint policy
            </button>
          ) : (
            <form className={styles.proxyForm} onSubmit={async (e) => {
              e.preventDefault();
              const github = form.provider === "github";
              const ok = await post({
                connection: form.connection, provider: form.provider, name: form.name,
                config: github
                  ? { app_id: form.app_id, installation_id: form.installation_id, private_key: form.private_key }
                  : { access_key_id: form.access_key_id, secret_access_key: form.secret_access_key,
                      region: form.region, role_arn: form.role_arn },
                scope: github
                  ? {
                      repositories: form.repositories.split(",").map((r) => r.trim()).filter(Boolean),
                      permissions: Object.fromEntries(form.permissions.split(",")
                        .map((p) => p.trim().split(":")).filter((p) => p.length === 2)),
                    }
                  : {
                      actions: form.actions.split(",").map((a) => a.trim()).filter(Boolean),
                      resources: form.resources.split(",").map((r) => r.trim()).filter(Boolean),
                    },
                max_ttl_seconds: form.max_ttl_seconds,
                allow_production: form.allow_production,
              }, "Mint policy created");
              if (ok) setShowForm(false);
            }}>
              <p>
                Opting a provider in seals its config to the server key. That
                credential leaves end-to-end encryption by your choice; agents
                only receive short-lived scoped credentials.
              </p>
              <label>Agent
                <select value={form.connection} required
                  onChange={(e) => setForm({ ...form, connection: e.target.value })}>
                  {connections.map((c) => (
                    <option key={c.connection} value={c.connection}>{c.agent}</option>
                  ))}
                </select>
              </label>
              <label>Provider
                <select value={form.provider}
                  onChange={(e) => setForm({ ...form, provider: e.target.value,
                    name: e.target.value === "github" ? "GITHUB_TOKEN" : "AWS_SESSION" })}>
                  <option value="github">GitHub App</option>
                  <option value="aws">AWS role</option>
                </select>
              </label>
              <label>Name
                <input required value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </label>
              {form.provider === "github" ? (<>
                <label>App ID
                  <input required inputMode="numeric" value={form.app_id}
                    onChange={(e) => setForm({ ...form, app_id: e.target.value })} />
                </label>
                <label>Installation ID
                  <input required inputMode="numeric" value={form.installation_id}
                    onChange={(e) => setForm({ ...form, installation_id: e.target.value })} />
                </label>
                <label>App private key (PEM)
                  <textarea required rows={4} value={form.private_key}
                    onChange={(e) => setForm({ ...form, private_key: e.target.value })} />
                </label>
                <label>Repositories (comma separated)
                  <input required placeholder="sintry, envi" value={form.repositories}
                    onChange={(e) => setForm({ ...form, repositories: e.target.value })} />
                </label>
                <label>Permissions (name:read or name:write)
                  <input required value={form.permissions}
                    onChange={(e) => setForm({ ...form, permissions: e.target.value })} />
                </label>
              </>) : (<>
                <label>Access key ID
                  <input required value={form.access_key_id}
                    onChange={(e) => setForm({ ...form, access_key_id: e.target.value })} />
                </label>
                <label>Secret access key
                  <input required type="password" value={form.secret_access_key}
                    onChange={(e) => setForm({ ...form, secret_access_key: e.target.value })} />
                </label>
                <label>Region
                  <input required value={form.region}
                    onChange={(e) => setForm({ ...form, region: e.target.value })} />
                </label>
                <label>Role ARN
                  <input required placeholder="arn:aws:iam::123456789012:role/envi-agent"
                    value={form.role_arn}
                    onChange={(e) => setForm({ ...form, role_arn: e.target.value })} />
                </label>
                <label>Actions (comma separated, no wildcards)
                  <input required value={form.actions}
                    onChange={(e) => setForm({ ...form, actions: e.target.value })} />
                </label>
                <label>Resources (comma separated ARNs)
                  <input required placeholder="arn:aws:s3:::bucket/*" value={form.resources}
                    onChange={(e) => setForm({ ...form, resources: e.target.value })} />
                </label>
              </>)}
              <label>Max lifetime (seconds, up to 3600)
                <input required type="number" min={60} max={3600} value={form.max_ttl_seconds}
                  onChange={(e) => setForm({ ...form, max_ttl_seconds: Number(e.target.value) })} />
              </label>
              <label className={styles.proxyCheck}>
                <input type="checkbox" checked={form.allow_production}
                  onChange={(e) => setForm({ ...form, allow_production: e.target.checked })} />
                Allow in production
              </label>
              <div className={styles.taskActions}>
                <button type="submit" className="button accent" disabled={!!busy}>
                  {busy ? "Working…" : "Create policy"}
                </button>
                <button type="button" className="button ghost" disabled={!!busy}
                  onClick={() => setShowForm(false)}>Cancel</button>
              </div>
            </form>
          )}
        </div>
      )}
      {receipts.length > 0 && (
        <div className={styles.allowedList}>
          <span>Recent mints</span>
          {list(receipts).slice(0, 10).map((r) => (
            <div key={r.id} className={styles.allowedRow}>
              <code>{r.provider} {r.name}</code>
              <span>
                {r.agent} · {r.outcome} · {new Date(r.created_at).toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
