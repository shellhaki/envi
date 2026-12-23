"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useConfirmation } from "@/components/confirmation";
import { useNotify } from "@/components/toast";
import { api } from "@/lib/api";
import { relativeTime } from "@/lib/utils";
import ApprovalCard from "../approval-card";
import type { Agent, Dashboard } from "./model";
import styles from "./agents.module.css";

// One pending decision from an environment endpoint. Names and scopes only,
// never secret values, matching what the Secrets tab cards show.
export type Approval = {
  key: string;
  kind: "task" | "proxy" | "minted";
  env: string;
  id: string;
  agent_id?: string; agent: string;
  title: string;
  reason: string;
  facts: [name: string, value: string | undefined][];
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
    .join("; ");

const providerNames: Record<string, string> = { github: "GitHub", aws: "AWS" };
const place = (card: { project?: string; environment?: string }) =>
  card.project ? `${card.project} / ${card.environment}` : undefined;

const endpoints = { task: "task-approvals", proxy: "proxy", minted: "minted" } as const;

// useApprovals gathers pending cards and receipts from every environment in
// the workspace, using the same endpoints the Secrets tab uses per
// environment. Failures for one environment never hide the others.
export function useApprovals(envIds: string[]) {
  const [cards, setCards] = useState<Approval[]>([]);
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
    const nextCards: Approval[] = [];
    const nextReceipts: Receipt[] = [];
    let failed = false;
    const jobs = envs.flatMap((env) => [
      api<{ pending: TaskCard[]; egress_receipts?: { id: string; agent_id?: string; agent: string; task_name: string; host: string; port: number; outcome: string; created_at: string }[] }>(
        `/environments/${env}/task-approvals`,
      ).then((data) => {
        for (const card of data.pending ?? [])
          nextCards.push({
            key: `task-${env}-${card.id}`, kind: "task", env, id: card.id, agent_id: card.agent_id, agent: card.agent,
            title: `Allow ${card.agent} to run ${card.command}?`,
            reason: taskReason[card.reason ?? "new"],
            facts: [
              ["Secrets", card.secret_names.join(", ")],
              ["Destinations", card.egress_hosts?.join(", ") || "None declared"],
              ["Changed", card.changed_files?.slice(0, 4).join(", ")],
              ["Environment", place(card)],
            ],
            production: !!card.is_production,
          });
        for (const receipt of data.egress_receipts ?? [])
          nextReceipts.push({
            key: `egress-${receipt.id}`, agent_id: receipt.agent_id, agent: receipt.agent,
            at: receipt.created_at, label: receipt.outcome === "blocked" ? "Destination blocked" : "Destination allowed",
            detail: `${receipt.host}:${receipt.port} from ${receipt.task_name}`,
          });
      }),
      api<{ pending: ProxyCard[]; receipts: { id: string; agent_id?: string; agent: string; secret_name: string; host: string; method: string; path: string; outcome: string; status_code?: number; created_at: string }[] }>(
        `/environments/${env}/proxy`,
      ).then((data) => {
        for (const card of data.pending ?? [])
          nextCards.push({
            key: `proxy-${env}-${card.id}`, kind: "proxy", env, id: card.id, agent_id: card.agent_id, agent: card.agent,
            title: `Allow ${card.agent} to call ${card.host}?`,
            reason: card.reason === "production"
              ? "Production proxy calls need a policy that explicitly allows production."
              : "This destination is not in the proxy policy for this secret.",
            facts: [
              ["Request", `${card.method} ${card.path}`],
              ["Secret", `${card.secret_name}, never sent to the agent`],
              ["Environment", place(card)],
            ],
            production: !!card.is_production,
          });
        for (const receipt of data.receipts ?? [])
          nextReceipts.push({
            key: `proxy-${receipt.id}`, agent_id: receipt.agent_id, agent: receipt.agent,
            label: `Proxy call ${receipt.outcome}${receipt.status_code ? ` (${receipt.status_code})` : ""}`,
            detail: `${receipt.method} ${receipt.host}${receipt.path}`,
            at: receipt.created_at,
          });
      }),
      api<{ pending: MintCard[]; receipts: { id: string; agent_id?: string; agent: string; provider: string; name: string; outcome: string; created_at: string }[] }>(
        `/environments/${env}/minted`,
      ).then((data) => {
        for (const card of data.pending ?? [])
          nextCards.push({
            key: `minted-${env}-${card.id}`, kind: "minted", env, id: card.id, agent_id: card.agent_id, agent: card.agent,
            title: `Allow ${card.agent} to mint ${card.name}?`,
            reason: card.reason === "production"
              ? "Production credentials need a policy that allows production."
              : "This scope is outside the policy for this agent.",
            facts: [
              ["Provider", providerNames[card.provider] ?? card.provider],
              ["Scope", scopeText(card.scope)],
              ["Lifetime", `${Math.round(card.ttl_seconds / 60)} minutes`],
              ["Environment", place(card)],
            ],
            production: !!card.is_production,
          });
        for (const receipt of data.receipts ?? [])
          nextReceipts.push({
            key: `minted-${receipt.id}`, agent_id: receipt.agent_id, agent: receipt.agent, label: `Credential ${receipt.outcome}`,
            detail: receipt.name,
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

const LIMIT = 6;

// NeedsYou lists every request waiting for a person at the top of Agents.
export function NeedsYou({
  requests, agents, review,
  cards,
  partial,
  refresh,
}: {
  requests: Dashboard["requests"];
  agents: Agent[];
  review: (request: Dashboard["requests"][number], button: HTMLButtonElement) => void;
  cards: Approval[];
  partial: boolean;
  refresh: () => Promise<void>;
}) {
  const ask = useConfirmation();
  const notify = useNotify();
  const [busy, setBusy] = useState("");
  const [all, setAll] = useState(false);
  if (!cards.length && !requests.length && !partial) return null;

  async function decide(card: Approval, decision: "once" | "always" | "deny") {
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

  const total = cards.length + requests.length;
  const shownRequests = all ? requests : requests.slice(0, LIMIT);
  return (
    <section className={styles.needsYou} aria-label="Approvals waiting for you">
      <h2>Waiting for approval</h2>
      {partial && (
        <p className={styles.needsPartial} role="status">
          Some environments could not be checked. Approvals there may be missing from this list.
        </p>
      )}
      <div className={styles.needsGrid}>
        {shownRequests.map(r => <article key={r.id} className={styles.needsCard}>
          <h3>{agents.find(a => a.id === r.agent_id)?.name} asks for {r.capability ?? r.action}</h3>
          <p>{r.reason}</p>
          <button className="button secondary" onClick={e => review(r,e.currentTarget)}>Review request</button>
        </article>)}
        {cards.slice(0, all ? undefined : LIMIT - shownRequests.length).map((card) => (
          <div key={card.key} className={styles.needsCard}>
            <ApprovalCard
              label={`Approval request from ${card.agent}`}
              title={card.title}
              production={card.production}
              reason={card.reason}
              facts={card.facts}
              always={!(card.kind === "task" && card.production)}
              disabled={!!busy}
              working={busy === card.key}
              decide={(decision) => decide(card, decision)}
            />
          </div>
        ))}
      </div>
      {!all && total > LIMIT && <button type="button" className="button ghost" onClick={() => setAll(true)}>Show all {total}</button>}
    </section>
  );
}

// ReceiptList is one agent's recent proxy calls, credentials and destinations.
export function ReceiptList({ receipts }: { receipts: Receipt[] }) {
  if (!receipts.length) return null;
  return (
    <details className={styles.receipts}>
      <summary>Recent calls and credentials</summary>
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
    </details>
  );
}
