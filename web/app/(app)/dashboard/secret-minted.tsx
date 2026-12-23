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
const initialForm = {
    connection: "", provider: "github", name: "GITHUB_TOKEN",
    app_id: "", installation_id: "", private_key: "",
    access_key_id: "", secret_access_key: "", region: "eu-west-1", role_arn: "",
    repositories: "", permissions: "contents:read",
    actions: "s3:GetObject", resources: "",
    max_ttl_seconds: 3600, allow_production: false,
  };

type Props = {
  report: Report;
  env: string;
  api: <T>(url: string, init?: RequestInit) => Promise<T>;
};

const providerNames: Record<string, string> = { github: "GitHub", aws: "AWS" };

const scopeText = (scope: Record<string, unknown>) =>
  Object.entries(scope)
    .map(([k, v]) => `${k}: ${Array.isArray(v)
      ? v.join(", ")
      : Object.entries(v as Record<string, unknown>)
          .map(([a, b]) => `${a} ${b}`).join(", ")}`)
    .join("; ");

// SecretMinted is the Secrets-tab home of minted credentials: pending cards,
// policies, active mints and receipts. Provider config is sealed to the
// server key on opt-in; the agent only ever receives a short-lived scoped
// credential, and lists carry names and scopes, never values.
export default function SecretMinted({ report, env, api }: Props) {
  const ask = useConfirmation();
  const { data, busy, loadError, retry, post } = usePolicyPanel<Data>(api, env, "minted");
  const [editor, setEditor] = useState<"open" | "edited" | null>(null);
  const [form, setForm] = useState(initialForm);
  function clearForm() { setEditor(null); setForm(initialForm); }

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

  usePanelStatus(report, "Minted credentials", data?.pending.length ?? 0, busy, editor === "edited", !!editor);
  const failure = loadError && <Retry error={loadError} retry={retry} />;
  if (!data) return failure || <Skeleton rows={2} />;
  const { policies, pending, mints, receipts, connections } = data;

  const active = mints.filter((m) => !m.revoked_at && new Date(m.expires_at) > new Date());

  return (
    <section className={styles.requests} aria-label="Minted credentials">
      {failure}
      {!data.configured && (
        <p className={styles.proxyNote}>
          Minted credentials are not configured on this instance yet (ENVI_PROXY_PRIVATE_KEY).
        </p>
      )}
      {pending.map((card) => (
        <div key={card.id} className={styles.taskCard}>
          <ApprovalCard
            label={`Credential request from ${card.agent}`}
            title={<>Allow {card.agent} to mint <code>{card.name}</code>?</>}
            production={card.is_production}
            reason={card.reason === "production"
              ? "Production credentials need a policy that allows production."
              : "This scope is outside the policy for this agent."}
            facts={[["Provider", providerNames[card.provider] ?? card.provider], ["Scope", scopeText(card.scope)], ["Lifetime", `${Math.round(card.ttl_seconds / 60)} minutes`]]}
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
              <code>{p.name}</code>
              <span>
                {p.agent}. {scopeText(p.scope)}{p.allow_production ? ". Production allowed" : ""}
              </span>
              <button type="button" className="button ghost danger-text" disabled={busy}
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
          <h3>Active credentials</h3>
          {active.map((m) => (
            <div key={m.id} className={styles.allowedRow}>
              <code>{m.name}</code>
              <span>
                {m.agent}, expires {new Date(m.expires_at).toLocaleString()}
              </span>
              <button type="button" className="button ghost danger-text" disabled={busy}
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
      {data.configured && !connections.length && <p className={styles.proxyNote}>Connect an agent to this project in Agents to add a policy.</p>}
      {data.configured && connections.length > 0 && (
        <div className={styles.policyEditor}>
          {!editor ? (
            <button type="button" className="button secondary" disabled={busy}
              onClick={() => {
                setForm((f) => ({ ...f, connection: f.connection || connections[0].connection }));
                setEditor("open");
              }}>
              Add policy
            </button>
          ) : (
            <form className={styles.proxyForm} onChange={() => setEditor("edited")} onSubmit={async (e) => {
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
              if (ok) clearForm();
            }}>
              <p>
                Envi encrypts the provider credential with the server key. It leaves
                end-to-end encryption. The agent receives only short-lived credentials
                with the permissions you choose.
              </p>
              <label>Agent
                <Select ariaLabel="Agent" value={form.connection} onChange={(v) => setForm({ ...form, connection: v })} options={connections.map((c) => ({ value: c.connection, label: c.agent }))} />
              </label>
              <label>Provider
                <Select ariaLabel="Provider" value={form.provider} onChange={(v) => setForm({ ...initialForm, connection: form.connection, provider: v, name: v === "github" ? "GITHUB_TOKEN" : "AWS_SESSION" })} options={[{ value: "github", label: "GitHub App" }, { value: "aws", label: "AWS role" }]} />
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
                  <input required placeholder="web, api" value={form.repositories}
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
      {receipts.length > 0 && (
        <details className={styles.allowedList}>
          <summary>Recent credentials</summary>
          {list(receipts).slice(0, 10).map((r) => (
            <div key={r.id} className={styles.allowedRow}>
              <code>{r.name}</code>
              <span>
                {r.agent}, {new Date(r.created_at).toLocaleString()}
              </span>
              <span className={styles.outcome}>{r.outcome}</span>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}
