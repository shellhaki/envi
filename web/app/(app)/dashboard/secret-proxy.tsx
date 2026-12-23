"use client";
import { Retry, Skeleton, list } from "./resource";
import { useConfirmation } from "@/components/confirmation";
import { usePolicyPanel } from "./use-policy-panel";
import { useState } from "react";
import ApprovalCard from "./approval-card";
import { usePanelStatus, type Report } from "./panel-status";
import styles from "./requests.module.css";
import Select from "@/components/select";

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
const initialForm = {
    connection: "", secret: "", host: "", methods: "GET, POST",
    path_prefix: "/", header_name: "Authorization",
    header_template: "Bearer {secret}", allow_production: false,
  };

type Props = {
  report: Report;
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
export default function SecretProxy({ report, env, api }: Props) {
  const ask = useConfirmation();
  const { data, busy, loadError, retry, post } = usePolicyPanel<Data>(api, env, "proxy");
  const [editor, setEditor] = useState<"open" | "edited" | null>(null);
  const [form, setForm] = useState(initialForm);
  function clearForm() { setEditor(null); setForm(initialForm); }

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

  usePanelStatus(report, "Secret proxy", data?.pending.length ?? 0, busy, editor === "edited", !!editor);
  const failure = loadError && <Retry error={loadError} retry={retry} />;
  if (!data) return failure || <Skeleton rows={2} />;
  const { policies, pending, receipts, connections, secret_names } = data;

  return (
    <section className={styles.requests} aria-label="Secret proxy">
      {failure}
      {!data.configured && (
        <p className={styles.proxyNote}>
          The proxy is not configured on this instance yet (ENVI_PROXY_PRIVATE_KEY).
        </p>
      )}
      {pending.map((card) => (
        <div key={card.id} className={styles.taskCard}>
          <ApprovalCard
            label={`Proxy request from ${card.agent}`}
            title={`Allow ${card.agent} to call ${card.host}?`}
            production={card.is_production}
            reason={reasonText[card.reason ?? "new_destination"]}
            facts={[["Request", `${card.method} ${card.path}`], ["Secret", `${card.secret_name}, never sent to the agent`]]}
            disabled={busy}
            decide={(decision) => decide(card, decision)}
          />
        </div>
      ))}
      {policies.length > 0 && (
        <div className={styles.allowedList}>
          <h3>Policies</h3>
          {policies.map((p) => (
            <div key={p.id} className={styles.allowedRow}>
              <code>{p.methods.join(", ")} {p.host}{p.path_prefix}</code>
              <span title={`Sent in ${p.header_name}, up to ${p.rate_per_minute} calls a minute`}>
                {p.agent} with {p.secret_name}{p.allow_production ? ", production allowed" : ""}
              </span>
              <button type="button" className="button ghost danger-text" disabled={busy}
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
      {data.configured && !connections.length && <p className={styles.proxyNote}>Connect an agent to this project in Agents to add a policy.</p>}
      {data.configured && !!connections.length && !secret_names.length && <p className={styles.proxyNote}>Save a secret in this environment before adding a policy.</p>}
      {data.configured && connections.length > 0 && secret_names.length > 0 && (
        <div className={styles.policyEditor}>
          {!editor ? (
            <button type="button" className="button secondary" disabled={busy}
              onClick={() => {
                setForm((f) => ({
                  ...f,
                  connection: f.connection || connections[0].connection,
                  secret: f.secret || secret_names[0],
                }));
                setEditor("open");
              }}>
              Add policy
            </button>
          ) : (
            <form className={styles.proxyForm} onChange={() => setEditor("edited")} onSubmit={async (e) => {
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
              if (ok) clearForm();
            }}>
              <p>
                Envi stores an encrypted copy of this secret on the proxy and adds it
                to approved requests. The agent receives only the responses. Create the policy
                again if you rotate the secret.
              </p>
              <label>Agent
                <Select ariaLabel="Agent" value={form.connection} onChange={(v) => setForm({ ...form, connection: v })} options={connections.map((c) => ({ value: c.connection, label: c.agent }))} />
              </label>
              <label>Secret
                <Select ariaLabel="Secret" value={form.secret} onChange={(v) => setForm({ ...form, secret: v })} options={secret_names.map((n) => ({ value: n, label: n }))} />
              </label>
              <label>Host
                <input required placeholder="api.example.com" value={form.host}
                  onChange={(e) => setForm({ ...form, host: e.target.value })} />
              </label>
              <label>Methods
                <input required value={form.methods}
                  onChange={(e) => setForm({ ...form, methods: e.target.value })} />
              </label>
              <details>
                <summary>Path and header</summary>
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
              </details>
              <label className={styles.proxyCheck}>
                <input type="checkbox" checked={form.allow_production}
                  onChange={(e) => setForm({ ...form, allow_production: e.target.checked })} />
                Allow in production
              </label>
              <div className={styles.taskActions}>
                <button type="submit" className="button primary" disabled={busy}>
                  {busy ? "Working…" : "Create policy"}
                </button>
                <button type="button" className="button ghost" disabled={busy}
                  onClick={clearForm}>Cancel</button>
              </div>
            </form>
          )}
        </div>
      )}
      {(data.secrets ?? []).some((x) => x.provider_host || x.proxy_opt_out) && (
        <div className={styles.allowedList}>
          <h3>Proxied by default</h3>
          <p>Envi keeps a copy of these keys outside end-to-end encryption so it can add them to agent requests. Turn off any key you want to keep end-to-end encrypted.</p>
          {(data.secrets ?? []).filter((x) => x.provider_host || x.proxy_opt_out).map((x) => (
            <div key={x.name} className={styles.allowedRow}>
              <code>{x.name}</code>
              <span>
                {x.proxy_opt_out ? "Off" : `Sent only to ${x.provider_host}`}
              </span>
              <button type="button" className="button ghost" disabled={!!busy}
                onClick={() => post(
                  { decision: "opt_out", secret: x.name, opt_out: !x.proxy_opt_out },
                  x.proxy_opt_out ? "Proxy default restored" : "Secret opted out of the proxy")}>
                {x.proxy_opt_out ? "Turn on" : "Turn off"}
              </button>
            </div>
          ))}
        </div>
      )}
      {receipts.length > 0 && (
        <details className={styles.allowedList}>
          <summary>Recent calls</summary>
          {list(receipts).slice(0, 10).map((r) => (
            <div key={r.id} className={styles.allowedRow}>
              <code>{r.method} {r.host}{r.path}</code>
              <span>
                {r.agent}, {new Date(r.created_at).toLocaleString()}
              </span>
              <span className={styles.outcome} data-blocked={r.outcome !== "allowed" || undefined}>{r.outcome}{r.status_code ? ` ${r.status_code}` : ""}</span>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}
