"use client";
import { useEffect, useRef, useState } from "react";
import { Bell } from "lucide-react";
import { useConfirmation } from "@/components/confirmation";
import { useNotify } from "@/components/toast";
import { api } from "@/lib/api";
import ApprovalCard, { type Decision } from "./approval-card";
import { useApprovals, type Approvals, type Command } from "./use-approvals";
import styles from "./inbox.module.css";

const why: Record<string, string> = {
  changed: "The code changed since you allowed it.",
  new_secret: "It now uses a secret you haven’t allowed it to use.",
  production: "Production asks every time.",
  unlock: "You always allow this. The agent restarted or a value changed, so its secrets need unlocking.",
};

const files = (names: string[]) =>
  names.slice(0, 4).join(", ") + (names.length > 4 ? ` and ${names.length - 4} more` : "");

const notices = ({ commands, secrets, access }: Approvals) => [
  ...commands.map((c) => ({ id: c.id, title: `Allow ${c.agent} to run a command?`, body: c.description || c.command })),
  ...secrets.map((s) => ({ id: s.id, title: `${s.agent} needs secrets`, body: `${s.names.join(", ")} for ${s.project}` })),
  ...access.map((a) => ({ id: a.id, title: `${a.agent} asks for access`, body: a.reason })),
];

// The bell: the one place where a person answers agents, for every project they manage.
export default function Inbox() {
  const ask = useConfirmation();
  const notify = useNotify();
  const { refresh, loaded, error, ...waiting } = useApprovals();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState("");
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const seen = useRef<Set<string> | null>(null);
  const count = waiting.commands.length + waiting.secrets.length + waiting.access.length;

  // Links in emails open the inbox.
  useEffect(() => {
    const url = new URL(location.href);
    if (!url.searchParams.has("inbox")) return;
    const timer = setTimeout(() => {
      url.searchParams.delete("inbox");
      history.replaceState(history.state, "", url);
      setOpen(true);
    });
    return () => clearTimeout(timer);
  }, []);

  // Browser notifications for what arrived since the last look.
  useEffect(() => {
    if (!loaded) return;
    const all = notices(waiting);
    if (seen.current && waiting.push && "Notification" in window && Notification.permission === "granted")
      for (const n of all) if (!seen.current.has(n.id)) new Notification(n.title, { body: n.body, tag: "envi-" + n.id });
    seen.current = new Set(all.map((n) => n.id));
  });

  useEffect(() => {
    if (!open) return;
    const inDialog = () => !!document.querySelector("dialog[open]");
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || inDialog()) return;
      setOpen(false);
      button.current?.focus();
    };
    const onPointer = (e: PointerEvent) => {
      if (!inDialog() && !wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  function toggle() {
    setOpen(!open);
    if (!open && waiting.push && "Notification" in window && Notification.permission === "default")
      void Notification.requestPermission().catch(() => 0);
  }

  async function decide(card: Command, decision: Decision) {
    if (busy) return;
    if (decision === "deny" && !await ask({
      title: `Deny ${card.agent}?`,
      description: `“${card.command}” will be refused without asking again. If its code changes, the agent can ask again.`,
      action: "Deny command", tone: "danger",
    })) return;
    setBusy(card.id);
    try {
      await api(`/environments/${card.environment_id}/task-approvals`, {
        method: "POST", body: JSON.stringify({ id: card.id, decision }),
      });
      notify(decision === "deny" ? "Command denied" : decision === "always" ? "Always allowed"
        : card.reason === "unlock" ? "Secrets unlocked" : "Allowed once");
    } catch (e) {
      notify((e as Error).message || "Could not answer. Try again.", "error");
    } finally {
      await refresh();
      setBusy("");
    }
  }

  return (
    <div className={styles.wrap} ref={wrap}>
      <button type="button" ref={button} className={"icon-btn " + styles.bell} aria-expanded={open} aria-controls="inbox"
        aria-label={count ? `Agent requests, ${count} waiting` : "Agent requests"} onClick={toggle}>
        <Bell aria-hidden="true" />
        {!!count && <span className={styles.badge} aria-hidden="true">{count > 9 ? "9+" : count}</span>}
      </button>
      {open && <section id="inbox" className={styles.panel} aria-label="Agent requests">
        <h2>Agent requests</h2>
        {!!waiting.commands.length && <p>An allowed command gets the real values. Allow only code you trust.</p>}
        {error && <p role="alert">Could not check for requests. <button type="button" className="button ghost" onClick={() => void refresh()}>Try again</button></p>}
        {!error && !loaded && <p>Checking…</p>}
        {!error && loaded && !count && <p>Nothing is waiting for you.</p>}
        {waiting.commands.map((c) => <div key={c.id} className={styles.item}>
          <ApprovalCard
            label={`${c.agent} wants to run a command`}
            title={<>{c.agent} wants to run <code>{c.command}</code></>}
            production={c.is_production}
            reason={[c.description && `“${c.description}”`, why[c.reason]].filter(Boolean).join(" ")}
            facts={[
              ["Project", `${c.project} / ${c.environment}`],
              ["Secrets", c.secret_names.join(", ")],
              ["Changed", c.changed_files.length ? files(c.changed_files) : undefined],
            ]}
            allow={c.reason === "unlock" ? "Unlock secrets" : undefined}
            always={!c.is_production && c.reason !== "unlock"}
            disabled={!!busy}
            working={busy === c.id}
            decide={(decision) => void decide(c, decision)}
          />
        </div>)}
        {waiting.secrets.map((s) => <article key={s.id} className={styles.item}>
          <h3>{s.agent} needs {s.names.length === 1 ? "a secret" : `${s.names.length} secrets`}</h3>
          <p><code>{s.names.join(", ")}</code></p>
          <p>{s.project} / {s.environment}</p>
          <a className="button secondary" href={`/dashboard/secrets?tools=requests&project=${s.project_id}&environment=${s.environment_id}`}>Add values</a>
        </article>)}
        {waiting.access.map((a) => <article key={a.id} className={styles.item}>
          <h3>{a.agent} asks for {a.wants}</h3>
          <p>{a.reason}</p>
          <a className="button secondary" href={`/dashboard/agents?scope=workspace&agent=${a.agent_id}&request=${a.id}`}>Review access</a>
        </article>)}
      </section>}
    </div>
  );
}
