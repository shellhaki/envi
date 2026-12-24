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
  kind: "task";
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
  changed_files?: string[]; description?: string; reason?: string;
  environment?: string; is_production?: boolean; project?: string;
};

const taskReason: Record<string, string> = {
  new: "This task has not been approved before.",
  changed: "The code this command runs changed since it was approved.",
  new_secret: "It asks for a secret that was not approved before.",
  production: "Production tasks ask every run. Secrets are exposed to the code as it changes while it runs.",
};

const place = (card: { project?: string; environment?: string }) =>
  card.project ? `${card.project} / ${card.environment}` : undefined;

const endpoints = { task: "task-approvals" } as const;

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
      api<{ pending: TaskCard[] }>(
        `/environments/${env}/task-approvals`,
      ).then((data) => {
        for (const card of data.pending ?? [])
          nextCards.push({
            key: `task-${env}-${card.id}`, kind: "task", env, id: card.id, agent_id: card.agent_id, agent: card.agent,
            title: `Allow ${card.agent} to run ${card.command}?`,
            reason: [card.description ? `Agent says: ${card.description}` : "", taskReason[card.reason ?? "new"]].filter(Boolean).join(" "),
            facts: [
              ["Command", card.command],
              ["Secrets", card.secret_names.join(", ")],
              ["Changed", card.changed_files?.slice(0, 4).join(", ")],
              ["Environment", place(card)],
            ],
            production: !!card.is_production,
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

// ReceiptList is one agent's recent activity receipts.
export function ReceiptList({ receipts }: { receipts: Receipt[] }) {
  if (!receipts.length) return null;
  return (
    <details className={styles.receipts}>
      <summary>Recent activity</summary>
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
