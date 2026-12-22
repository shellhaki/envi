"use client";
import { list } from "./resource";
import { useConfirmation } from "@/components/confirmation";
import { useNotify } from "@/components/toast";
import { useState, useEffect } from "react";
import { ShieldCheck } from "@/components/icons";
import styles from "./requests.module.css";

type Policy = {
  id: string; agent: string; secret_name: string; host: string;
  methods: string[]; path_prefix: string; header_name: string;
  rate_per_minute: number; allow_production: boolean; is_production?: boolean; source?: string;
};
type Card = {
  id: string; agent: string; secret_name: string; host: string;
  method: string; path: string; reason?: string;
  environment?: string; is_production?: boolean; project?: string;
};
type Receipt = {
  id: string; agent: string; secret_name: string; host: string;
  method: string; path: string; outcome: string; status_code?: number;
  created_at: string;
};
type Data = {
  configured: boolean; policies: Policy[]; pending: Card[];
  receipts: Receipt[]; connections: { connection: string; agent: string }[];
  secret_names: string[];
  secrets?: { name: string; proxy_opt_out: boolean; provider_host: string | null }[];
};
type Props = {
  env: string;
  api: <T>(url: string, init?: RequestInit) => Promise<T>;
};

const reasonText: Record<string, string> = {
  new_destination: "This destination is not in the proxy policy for this secret.",
  production: "Production proxy calls need a policy that explicitly allows production.",
};

// SecretProxy is the Secrets-tab home of the proxy: pending cards, policies,
// receipts, and the form that opts one secret in for one agent. The value is
// sealed to the proxy when a policy is created; the agent never receives it.
export default function SecretProxy({ env, api }: Props) {
  const ask = useConfirmation();
  const notify = useNotify();
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    connection: "", secret: "", host: "", methods: "GET, POST",
    path_prefix: "/", header_name: "Authorization",
    header_template: "Bearer {secret}", allow_production: false,
  });
  const url = "/environments/" + env + "/proxy";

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
      title: `Deny ${card.agent} calling ${card.method} ${card.host}${card.path}?`,
      description: "This exact request will be refused without asking again.",
      action: "Deny request", tone: "danger",
    })) return;
    if (decision === "always" && !await ask({
      title: `Always allow ${card.agent} to use ${card.secret_name} at ${card.host}?`,
      description: "Envi seals a copy of the secret to the proxy and attaches it server-side. The agent only receives responses. Rotating the secret later needs a fresh policy.",
      action: "Always allow", tone: "warning",
    })) return;
    await post({ id: card.id, decision },
      decision === "once" ? "Allowed once" : decision === "always" ? "Proxy policy created" : "Request denied");
  }

  if (!data) return null;
  const { policies, pending, receipts, connections, secret_names } = data;
  if (!data.configured && !pending.length && !policies.length) return null;

  return (
    <section className={styles.requests} aria-label="Secret proxy">
      <header>
        <ShieldCheck />
        <strong>Secret proxy</strong>
        <span>Agents call APIs with a secret they never see</span>
      </header>
      <p className={styles.proxyNote}>
        On by default for known API keys (OpenAI, Anthropic, Stripe, GitHub and
        similar): saving one creates its proxy policy automatically, and agent
        tasks get a placeholder while Envi attaches the real value server-side.
        That means a copy of those secrets is sealed to the proxy and leaves
        end-to-end encryption. Opt any secret out below. Production always
        asks the first time. Database URLs and signing keys are never proxied.
      </p>
      {!data.configured && (
        <p className={styles.proxyNote}>
          The proxy is not configured on this instance yet (ENVI_PROXY_PRIVATE_KEY).
        </p>
      )}
      {pending.map((card) => (
        <article key={card.id} className={styles.taskCard} aria-label={`Proxy request from ${card.agent}`}>
          <div className={styles.taskHead}>
            <strong>
              Allow {card.agent} to call {card.host} with {card.secret_name}?
            </strong>
            {card.is_production && <span className="badge prod">Production</span>}
          </div>
          <p>
            {card.project && <>{card.project} · {card.environment} · </>}
            Secret: {card.secret_name} (attached by Envi, never sent to the agent)
          </p>
          <p className={styles.taskReason}>{reasonText[card.reason ?? "new_destination"]}</p>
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
          <span>Proxy policies</span>
          {policies.map((p) => (
            <div key={p.id} className={styles.allowedRow}>
              <code>{p.methods.join(", ")} {p.host}{p.path_prefix}</code>
              <span>
                {p.agent} · {p.secret_name} · {p.header_name} · {p.rate_per_minute}/min
                {p.allow_production ? " · production allowed" : ""}
                {p.source === "auto" ? " · default policy" : ""}
              </span>
              <button type="button" className="button ghost danger-text" disabled={!!busy}
                onClick={async () => {
                  if (await ask({
                    title: `Revoke proxy access to ${p.secret_name} at ${p.host}?`,
                    description: `${p.agent} will need a fresh approval before calling this destination again.`,
                    action: "Revoke policy", tone: "danger",
                  })) await post({ id: p.id, decision: "revoke" }, "Policy revoked");
                }}>
                Revoke
              </button>
            </div>
          ))}
        </div>
      )}
      {data.configured && connections.length > 0 && secret_names.length > 0 && (
        <div className={styles.allowedList}>
          {!showForm ? (
            <button type="button" className="button secondary" disabled={!!busy}
              onClick={() => {
                setForm((f) => ({
                  ...f,
                  connection: f.connection || connections[0].connection,
                  secret: f.secret || secret_names[0],
                }));
                setShowForm(true);
              }}>
              Add proxy policy
            </button>
          ) : (
            <form className={styles.proxyForm} onSubmit={async (e) => {
              e.preventDefault();
              const ok = await post({
                connection: form.connection, secret: form.secret,
                host: form.host.trim().toLowerCase(),
                methods: form.methods.split(",").map((m) => m.trim().toUpperCase()).filter(Boolean),
                path_prefix: form.path_prefix || "/",
                header_name: form.header_name,
                header_template: form.header_template,
                allow_production: form.allow_production,
              }, "Proxy policy created");
              if (ok) setShowForm(false);
            }}>
              <p>
                Opting a secret in seals a copy to the proxy. Envi attaches it to
                approved requests server-side; the agent only receives responses.
              </p>
              <label>Agent
                <select value={form.connection} required
                  onChange={(e) => setForm({ ...form, connection: e.target.value })}>
                  {connections.map((c) => (
                    <option key={c.connection} value={c.connection}>{c.agent}</option>
                  ))}
                </select>
              </label>
              <label>Secret
                <select value={form.secret} required
                  onChange={(e) => setForm({ ...form, secret: e.target.value })}>
                  {secret_names.map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
              <label>Host
                <input required placeholder="api.stripe.com" value={form.host}
                  onChange={(e) => setForm({ ...form, host: e.target.value })} />
              </label>
              <label>Methods
                <input required value={form.methods}
                  onChange={(e) => setForm({ ...form, methods: e.target.value })} />
              </label>
              <label>Path prefix
                <input value={form.path_prefix}
                  onChange={(e) => setForm({ ...form, path_prefix: e.target.value })} />
              </label>
              <label>Header
                <input value={form.header_name}
                  onChange={(e) => setForm({ ...form, header_name: e.target.value })} />
              </label>
              <label>Header template
                <input value={form.header_template}
                  onChange={(e) => setForm({ ...form, header_template: e.target.value })} />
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
      {(data.secrets ?? []).some((x) => x.provider_host || x.proxy_opt_out) && (
        <div className={styles.allowedList}>
          <span>Default proxy per secret</span>
          {(data.secrets ?? []).filter((x) => x.provider_host || x.proxy_opt_out).map((x) => (
            <div key={x.name} className={styles.allowedRow}>
              <code>{x.name}</code>
              <span>
                {x.proxy_opt_out ? "Opted out · approved-task flow only"
                  : `Proxied by default to ${x.provider_host}`}
              </span>
              <button type="button" className="button ghost" disabled={!!busy}
                onClick={() => post(
                  { decision: "opt_out", secret: x.name, opt_out: !x.proxy_opt_out },
                  x.proxy_opt_out ? "Proxy default restored" : "Secret opted out of the proxy")}>
                {x.proxy_opt_out ? "Opt back in" : "Opt out"}
              </button>
            </div>
          ))}
        </div>
      )}
      {receipts.length > 0 && (
        <div className={styles.allowedList}>
          <span>Recent proxy calls</span>
          {list(receipts).slice(0, 10).map((r) => (
            <div key={r.id} className={styles.allowedRow}>
              <code>{r.method} {r.host}{r.path}</code>
              <span>
                {r.agent} · {r.secret_name} · {r.outcome}
                {r.status_code ? ` · ${r.status_code}` : ""} ·{" "}
                {new Date(r.created_at).toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
