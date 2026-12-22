"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useConfirmation } from "@/components/confirmation";
import { useNotify } from "@/components/toast";
import { api } from "@/lib/api";
import { relativeTime } from "@/lib/utils";
import type { Agent, Dashboard } from "./model";
import styles from "./agents.module.css";

// One pending decision from an environment endpoint. Names and scopes only,
// never secret values, matching what the Secrets tab cards show.
export type ApprovalCard = {
  key: string;
  kind: "task" | "proxy" | "minted";
  env: string;
  id: string;
  agent_id?: string; agent: string;
  title: string;
  detail: string;
  production: boolean;
};

export type Receipt = {
  key: string;
  agent_id?: string; agent: string;
  label: string;
  detail: string;
  at?: string;
};

type TaskCard = {
  id: string; agent_id?: string; agent: string; command: string; secret_names: string[];
  changed_files?: string[]; egress_hosts?: string[]; reason?: string;
  environment?: string; is_production?: boolean; project?: string;
};
type ProxyCard = {
  id: string; agent_id?: string; agent: string; secret_name: string; host: string;
  method: string; path: string; reason?: string;
  environment?: string; is_production?: boolean; project?: string;
};
type MintCard = {
  id: string; agent_id?: string; agent: string; provider: string; name: string;
  scope: Record<string, unknown>; ttl_seconds: number; reason?: string;
  environment?: string; is_production?: boolean; project?: string;
};

const taskReason: Record<string, string> = {
  new: "This task has not been approved before.",
  changed: "The code this command runs changed since it was approved.",
  new_secret: "It asks for a secret that was not approved before.",
  production: "Production tasks ask every run. Secrets are exposed to the code as it changes while it runs.",
  new_destination: "It wants to reach a destination that was not approved before.",
};

const scopeText = (scope: Record<string, unknown>) =>
  Object.entries(scope)
    .map(([k, v]) =>
      `${k}: ${Array.isArray(v) ? v.join(", ") : typeof v === "object" && v
        ? Object.entries(v as Record<string, unknown>).map(([a, b]) => `${a} ${b}`).join(", ")
        : String(v)}`)
    .join(" · ");

const endpoints = { task: "task-approvals", proxy: "proxy", minted: "minted" } as const;

// useApprovals gathers pending cards and receipts from every environment in
// the workspace, using the same endpoints the Secrets tab uses per
// environment. Failures for one environment never hide the others.
export function useApprovals(envIds: string[]) {
  const [cards, setCards] = useState<ApprovalCard[]>([]);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [partial, setPartial] = useState(false);
  const key = [...envIds].sort().join(",");
  const [loaded, setLoaded] = useState("");
  const generation = useRef(0);

  const refresh = useCallback(async () => {
    const gen = ++generation.current;
    const envs = key ? key.split(",") : [];
    if (!envs.length) {
      setCards([]);
      setReceipts([]);
      setPartial(false);
      return;
    }
    const nextCards: ApprovalCard[] = [];
    const nextReceipts: Receipt[] = [];
    let failed = false;
    const jobs = envs.flatMap((env) => [
      api<{ pending: TaskCard[]; egress_receipts?: { id: string; agent_id?: string; agent: string; task_name: string; host: string; port: number; outcome: string; created_at: string }[] }>(
        `/environments/${env}/task-approvals`,
      ).then((data) => {
        for (const card of data.pending ?? [])
          nextCards.push({
            key: `task-${env}-${card.id}`, kind: "task", env, id: card.id, agent_id: card.agent_id, agent: card.agent,
            title: `Allow ${card.agent} to run "${card.command}"?`,
            detail: [
              taskReason[card.reason ?? "new"],
              card.changed_files?.length ? `Changed: ${card.changed_files.slice(0, 4).join(", ")}` : "",
              `Secrets: ${card.secret_names.join(", ")}`,
              card.egress_hosts?.length ? `Destinations: ${card.egress_hosts.join(", ")}` : "Destinations: none declared",
              card.project ? `${card.project} · ${card.environment}` : "",
            ].filter(Boolean).join(" "),
            production: !!card.is_production,
          });
        for (const receipt of data.egress_receipts ?? [])
          nextReceipts.push({
            key: `egress-${receipt.id}`, agent_id: receipt.agent_id, agent: receipt.agent,
            at: receipt.created_at, label: receipt.outcome === "blocked" ? "Destination blocked" : "Egress call",
            detail: `${receipt.host}:${receipt.port} · ${receipt.task_name} · ${receipt.outcome}`,
          });
      }),
      api<{ pending: ProxyCard[]; receipts: { id: string; agent_id?: string; agent: string; secret_name: string; host: string; method: string; path: string; outcome: string; status_code?: number; created_at: string }[] }>(
        `/environments/${env}/proxy`,
      ).then((data) => {
        for (const card of data.pending ?? [])
          nextCards.push({
            key: `proxy-${env}-${card.id}`, kind: "proxy", env, id: card.id, agent_id: card.agent_id, agent: card.agent,
            title: `Allow ${card.agent} to call ${card.method} ${card.host}${card.path}?`,
            detail: [
              card.reason === "production"
                ? "Production proxy calls need a policy that explicitly allows production."
                : "This destination is not in the proxy policy for this secret.",
              `Secret: ${card.secret_name}, attached server-side. The agent never sees it.`,
              card.project ? `${card.project} · ${card.environment}` : "",
            ].filter(Boolean).join(" "),
            production: !!card.is_production,
          });
        for (const receipt of data.receipts ?? [])
          nextReceipts.push({
            key: `proxy-${receipt.id}`, agent_id: receipt.agent_id, agent: receipt.agent, label: "Proxy call",
            detail: `${receipt.method} ${receipt.host}${receipt.path} · ${receipt.outcome}${receipt.status_code ? ` · ${receipt.status_code}` : ""}`,
            at: receipt.created_at,
          });
      }),
      api<{ pending: MintCard[]; receipts: { id: string; agent_id?: string; agent: string; provider: string; name: string; outcome: string; created_at: string }[] }>(
        `/environments/${env}/minted`,
      ).then((data) => {
        for (const card of data.pending ?? [])
          nextCards.push({
            key: `minted-${env}-${card.id}`, kind: "minted", env, id: card.id, agent_id: card.agent_id, agent: card.agent,
            title: `Allow ${card.agent} to mint ${card.provider} ${card.name}?`,
            detail: [
              card.reason === "production"
                ? "Production mints need a policy that explicitly allows production."
                : "This scope is outside the mint policy for this agent.",
              `${scopeText(card.scope)} · expires in ${Math.round(card.ttl_seconds / 60)} min`,
              card.project ? `${card.project} · ${card.environment}` : "",
            ].filter(Boolean).join(" "),
            production: !!card.is_production,
          });
        for (const receipt of data.receipts ?? [])
          nextReceipts.push({
            key: `minted-${receipt.id}`, agent_id: receipt.agent_id, agent: receipt.agent, label: "Credential request",
            detail: `${receipt.provider} ${receipt.name} · ${receipt.outcome}`,
            at: receipt.created_at,
          });
      }),
    ]);
    const settled = await Promise.allSettled(jobs);
    if (gen !== generation.current) return;
    failed = settled.some((result) => result.status === "rejected");
    setLoaded(key);
    setCards(nextCards);
    setReceipts(
      nextReceipts.sort((a, b) => Date.parse(b.at ?? "") - Date.parse(a.at ?? "")),
    );
    setPartial(failed);
  }, [key]);

  useEffect(() => {
    void Promise.resolve().then(refresh);
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, 30000);
    return () => {
      generation.current += 1;
      clearInterval(timer);
    };
  }, [refresh]);

  return loaded === key ? { cards, receipts, partial, refresh } : { cards: [], receipts: [], partial: false, refresh };
}

// NeedsYou is the black approval strip at the top of Agents. It collapses
// entirely when nothing is waiting.
export function NeedsYou({
  requests, agents, review,
  cards,
  partial,
  refresh,
}: {
  requests: Dashboard["requests"];
  agents: Agent[];
  review: (request: Dashboard["requests"][number], button: HTMLButtonElement) => void;
  cards: ApprovalCard[];
  partial: boolean;
  refresh: () => Promise<void>;
}) {
  const ask = useConfirmation();
  const notify = useNotify();
  const [busy, setBusy] = useState("");
  if (!cards.length && !requests.length && !partial) return null;

  async function decide(card: ApprovalCard, decision: "once" | "always" | "deny") {
    if (busy) return;
    if (
      decision === "deny" &&
      !(await ask({
        title: `Deny this request from ${card.agent}?`,
        description: "This exact request will be refused without asking again. A changed request asks as new.",
        action: "Deny request",
        tone: "danger",
      }))
    )
      return;
    if (
      decision === "always" &&
      card.kind === "proxy" &&
      !(await ask({
        title: `Always allow ${card.agent} this proxy call?`,
        description:
          "Envi seals a copy of the secret to the proxy and attaches it server-side. The agent only receives responses. Rotating the secret later needs a fresh policy.",
        action: "Always allow",
        tone: "warning",
      }))
    )
      return;
    if (
      decision === "always" &&
      card.kind === "minted" &&
      !(await ask({
        title: `Always allow ${card.agent} to mint this scope?`,
        description: "The policy widens to cover exactly this scope. Credentials stay short-lived and scoped.",
        action: "Always allow",
        tone: "warning",
      }))
    )
      return;
    setBusy(card.key);
    try {
      await api(`/environments/${card.env}/${endpoints[card.kind]}`, {
        method: "POST",
        body: JSON.stringify({ id: card.id, decision }),
      });
      notify(
        decision === "once"
          ? "Allowed once"
          : decision === "always"
            ? "Always allowed for this exact request"
            : "Request denied",
      );
      await refresh();
    } catch (error) {
      notify(error instanceof Error ? error.message : "Request failed", "error");
      await refresh();
    } finally {
      setBusy("");
    }
  }

  return (
    <section className={styles.needsYou} aria-label="Approvals waiting for you">
      <h2>
        Approval inbox · {cards.length + requests.length}
      </h2>
      {partial && (
        <p className={styles.needsPartial} role="status">
          Some environments could not be checked. Approvals there may be missing from this list.
        </p>
      )}
      <div className={styles.needsGrid}>
        {requests.map(r => <article key={r.id} className={styles.needsCard}>
          <h3>{agents.find(a => a.id === r.agent_id)?.name} · {r.capability ?? r.action}</h3>
          <p>{r.reason}</p>
          <button className="button secondary" onClick={e => review(r,e.currentTarget)}>Review request</button>
        </article>)}
        {cards.map((card) => (
          <article key={card.key} className={styles.needsCard}>
            <p className={styles.needsKind}>
              {card.agent} · {card.kind === "task" ? "task approval" : card.kind === "proxy" ? "secret proxy" : "minted credential"}
              {card.production && <span className="badge prod">Production</span>}
            </p>
            <h3>{card.title}</h3>
            <p>{card.detail}</p>
            <div className={styles.needsActions}>
              <button
                type="button"
                className="button accent"
                disabled={!!busy}
                onClick={() => decide(card, "once")}
              >
                {busy === card.key ? "Working…" : "Allow once"}
              </button>
              {!(card.kind === "task" && card.production) && <button
                type="button"
                className={styles.needsSecondary}
                disabled={!!busy}
                onClick={() => decide(card, "always")}
              >
                Always allow this
              </button>}
              <button
                type="button"
                className={styles.needsDeny}
                disabled={!!busy}
                onClick={() => decide(card, "deny")}
              >
                Deny
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

// ReceiptList is the drawer's proxy, minted and egress receipts for one agent.
export function ReceiptList({ receipts }: { receipts: Receipt[] }) {
  if (!receipts.length) return null;
  return (
    <div className={styles.receipts}>
      <h3>Proxy, minted and egress receipts</h3>
      {receipts.slice(0, 12).map((receipt) => (
        <div key={receipt.key} className={styles.receipt}>
          <div>
            <strong>{receipt.label}</strong>
            <small>{receipt.detail}</small>
          </div>
          {receipt.at && (
            <time dateTime={receipt.at} title={new Date(receipt.at).toLocaleString()}>
              {relativeTime(receipt.at)}
            </time>
          )}
        </div>
      ))}
    </div>
  );
}
