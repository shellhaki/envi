"use client";
import { Retry, Skeleton, list } from "./resource";
import { useConfirmation } from "@/components/confirmation";
import { useNotify } from "@/components/toast";
import { useState, useEffect, useRef } from "react";
import { ChevronDown, KeyRound, X } from "@/components/icons";
import { usePanelStatus, type Report } from "./panel-status";
import styles from "./requests.module.css";
import { groupRequests } from "./request-status";
type Request = {
  id: string;
  key_name: string;
  description: string;
  how_to_get?: string;
  agent: string;
  runtime: boolean;
  optional: boolean;
  filled: boolean;
  authorized: boolean;
};
type TaskCard = {
  id: string;
  agent: string;
  task_name: string;
  command: string;
  fingerprint: string;
  secret_names: string[];
  changed_files?: string[];
  egress_hosts?: string[];
  reason?: string;
  environment?: string;
  is_production?: boolean;
  project?: string;
};
const reasonText: Record<string, string> = {
  new: "This task has not been approved before.",
  changed: "The code this command runs changed since it was approved.",
  new_secret: "It asks for a secret it was not approved for before.",
  production: "Production tasks ask every run. Secrets are exposed to the code as it changes while it runs.",
  new_destination: "It wants to reach a destination that was not approved before.",
};
type Props = {
  report: Report;
  env: string;
  revision: number;
  api: <T>(url: string, init?: RequestInit) => Promise<T>;
  reload: () => void;
};
export default function SecretRequests({ report, env, revision, api, reload }: Props) {
  const ask = useConfirmation();
  const notify = useNotify();
  const [rows, setRows] = useState<Request[]>([]);
  const [cards, setCards] = useState<TaskCard[]>([]);
  const [allowed, setAllowed] = useState<TaskCard[]>([]);
  const [receipts, setReceipts] = useState<{id:string;agent:string;task_name:string;host:string;port:number;outcome:string}[]>([]);
  const [attempt, retry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [taskError, setTaskError] = useState("");
  const [error, setError] = useState("");
  const [guide, setGuide] = useState("");
  const [busy, setBusy] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [selectedReady, setSelectedReady] = useState<string[]>([]);
  const [entered, setEntered] = useState<string[]>([]);
  const fields = useRef(new Map<string, HTMLInputElement>());
  const url = "/environments/" + env + "/placeholders";
  const cardsUrl = "/environments/" + env + "/task-approvals";
  useEffect(() => {
    if (busy) return;
    let active = true;
    let pending = false;
    const refresh = () => {
      if (document.hidden || pending) return;
      pending = true;
      const tasks = api<{ pending: TaskCard[]; allowed: TaskCard[]; egress_receipts?: typeof receipts }>(cardsUrl)
        .then((data) => {
          if (active) {
            setTaskError("");
            setCards(list(data.pending));
            setAllowed(list(data.allowed));
            setReceipts(list(data.egress_receipts ?? []));
          }
        })
        .catch(e => {
          if (!active) return;
          if (e.status === 403) {
            setCards([]);
            setAllowed([]);
            setReceipts([]);
            setTaskError("You don’t have access to task approvals.");
          } else setTaskError("Could not load task approvals.");
        });
      const placeholders = api<Request[]>(url)
        .then((data) => {
          if (active) {
            setRows(list(data));
            const { pending: open, ready: done } = groupRequests(data);
            setSelectedReady(old => done.length > 1 ? old.filter(id => done.some(r => r.id === id)) : []);
            setSelected(old => open.length > 1 ? old.filter(id => open.some(r => r.id === id)) : []);
            setEntered((old) => old.filter((id) => data.some((r) => r.id === id && !r.filled)));
            setError("");
          }
        })
        .catch((e) => {
          if (!active) return;
          if (e.status === 403) {
            setRows([]);
            setSelectedReady([]);
            setSelected([]);
            setEntered([]);
          }
          setError(e.status === 403 ? "You don’t have access to these requests." : e.message || "Could not refresh agent requests.");
        });
      void Promise.allSettled([tasks, placeholders]).then(() => {
        if (active) setLoading(false);
        pending = false;
      });
    };
    document.addEventListener("visibilitychange", refresh);
    refresh();
    const timer = setInterval(refresh, 15000);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [api, url, cardsUrl, revision, busy, attempt]);

  const { pending, ready, required, requiredReady } = groupRequests(rows);
  const checkedReady = ready.filter(r => selectedReady.includes(r.id));
  const checked = pending.filter((r) => selected.includes(r.id));
  const drafts = (checked.length ? checked : pending).filter((r) => !r.filled && entered.includes(r.id));
  const allChecked = pending.length > 0 && checked.length === pending.length;

  async function apply(action: "save" | "dismiss" | "approve", targets: Request[]) {
    if (busy || !targets.length) return;
    if (action === "save") {
      const names = new Set<string>();
      for (const { key_name } of targets) {
        if (names.has(key_name)) {
          notify(`Several requests have a value for ${key_name}. Select one to save.`, "error");
          return;
        }
        names.add(key_name);
      }
    }
    const first = targets[0];
    const count = targets.length;
    const multiple = count > 1;
    setBusy(multiple ? action : first.id);
    try {
      if (action === "dismiss" && !await ask({
        title: multiple ? `Dismiss ${count} requests?` : `Dismiss ${first.key_name}?`,
        description: multiple
          ? "This removes the selected requests, their task access and any unsaved entries. Saved secrets stay in this environment."
          : `This removes ${first.agent}’s request and its task access. The saved secret stays in this environment.`,
        action: multiple ? "Dismiss requests" : "Dismiss request",
        tone: "danger",
      })) return;
      if (action === "approve" && !await ask({
        title: `Allow runtime access to ${first.key_name}?`,
        description: `Task code running in ${first.agent}’s current session will be able to read this secret’s saved value.`,
        action: "Approve runtime", tone: "warning",
      })) return;

      // Serialize writes to the same environment. Keep drafts in their password
      // fields and refresh once, after all independent requests have settled.
      const completed = new Set<string>();
      let message = "";
      for (const { id } of targets) {
        const field = fields.current.get(id);
        if (action === "save" && !field?.value) continue;
        const body = action === "dismiss" ? { dismiss: true }
          : action === "approve" ? { existing: true, runtime: true }
          : { value: field?.value, runtime: "default" };
        try {
          await api(url, { method: "POST", body: JSON.stringify({ id, ...body }) });
          completed.add(id);
          if (field) field.value = "";
        } catch (e) {
          message = (e as Error).message;
        }
      }
      const failed = targets.filter((r) => !completed.has(r.id));
      setSelected((ids) => ids.filter((id) => !completed.has(id)));
      setSelectedReady(ids => ids.filter(id => !completed.has(id)));
      setEntered((ids) => ids.filter((id) => !completed.has(id)));
      if (action === "dismiss") setRows((old) => old.filter((r) => !completed.has(r.id)));
      if (action === "save" && completed.size) reload();
      if (failed.length) {
        notify(multiple ? `${completed.size} of ${count} ${action === "save" ? "saved" : "dismissed"}. Check ${failed[0].key_name}${failed.length > 1 ? " and " + (failed.length - 1) + " more" : ""}.` : message || "Request failed", "error");
      } else if (multiple) {
        notify(action === "save" ? `${count} secrets saved` : `${count} requests dismissed`);
      } else {
        notify(action === "dismiss" ? "Request dismissed" : action === "approve" ? "Runtime access approved" : "Secret saved");
      }
    } finally {
      setBusy("");
    }
  }
  async function decide(card: TaskCard, decision: "once" | "always" | "deny" | "revoke") {
    if (busy) return;
    if (decision === "deny" && !await ask({
      title: `Deny ${card.agent} running "${card.command}"?`,
      description: "This exact code will be refused without asking again. Changed code asks as a new request.",
      action: "Deny task", tone: "danger",
    })) return;
    if (decision === "revoke" && !await ask({
      title: `Revoke "${card.command}"?`,
      description: `${card.agent} will need a fresh approval before this task receives secrets again.`,
      action: "Revoke approval", tone: "danger",
    })) return;
    setBusy(card.id);
    try {
      await api(cardsUrl, { method: "POST", body: JSON.stringify({ id: card.id, decision }) });
      setCards((old) => old.filter((c) => c.id !== card.id));
      if (decision === "revoke") setAllowed((old) => old.filter((c) => c.id !== card.id));
      notify(decision === "once" ? "Allowed once" : decision === "always"
        ? "Always allowed for this exact code" : decision === "deny" ? "Task denied" : "Approval revoked");
      retry((n) => n + 1);
    } catch (e) {
      notify((e as Error).message || "Request failed", "error");
    } finally {
      setBusy("");
    }
  }

  usePanelStatus(report, "Requests", pending.length + cards.length, !!busy, entered.length > 0,
    !!(entered.length || selected.length || selectedReady.length || guide));
  if (loading) return <Skeleton rows={3} />;
  return (
    <section className={styles.requests}>
      <header>
        <KeyRound />
        <strong>Agent requests</strong>
        {required ? (
          <>
            <span>{requiredReady} of {required} required ready</span>
            <progress aria-label="Required secrets ready" value={requiredReady} max={required} />
          </>
        ) : rows.length ? <span>All optional</span> : null}
      </header>
      {cards.map((card) => (
        <article key={card.id} className={styles.taskCard} aria-label={`Approval request from ${card.agent}`}>
          <div className={styles.taskHead}>
            <strong>Allow {card.agent} to run <code>{card.command}</code>?</strong>
            {card.is_production && <span className="badge prod">Production</span>}
          </div>
          <p>
            {card.project && <>{card.project} · {card.environment} · </>}
            Secrets: {card.secret_names.join(", ")}
          </p>
          <p className={styles.taskReason}>{reasonText[card.reason ?? "new"]}</p>
          <p className={styles.changedFiles}>
            Destinations: {card.egress_hosts?.length ? card.egress_hosts.join(", ") : "none declared"}
            {" "}· Envi blocks other destinations for clients honouring proxy settings. Raw sockets can bypass this; it is not a firewall.
          </p>
          {!!card.changed_files?.length && (
            <p className={styles.changedFiles}>
              Changed: {card.changed_files.slice(0, 8).join(", ")}
              {card.changed_files.length > 8 && ` and ${card.changed_files.length - 8} more`}
            </p>
          )}
          <div className={styles.taskActions}>
            <button type="button" className="button accent" disabled={!!busy}
              onClick={() => decide(card, "once")}>
              {busy === card.id ? "Working…" : "Allow once"}
            </button>
            {!card.is_production && <button type="button" className="button secondary" disabled={!!busy}
              onClick={() => decide(card, "always")}>
              Always allow this
            </button>}
            <button type="button" className="button ghost danger-text" disabled={!!busy}
              onClick={() => decide(card, "deny")}>
              Deny
            </button>
          </div>
        </article>
      ))}
      {allowed.length > 0 && (
        <div className={styles.allowedList}>
          <span>Approved tasks</span>
          {allowed.map((card) => (
            <div key={card.id} className={styles.allowedRow}>
              <code>{card.command}</code>
              <span>{card.agent} · {card.secret_names.join(", ")}{card.egress_hosts?.length ? " · " + card.egress_hosts.join(", ") : ""}</span>
              <button type="button" className="button ghost danger-text" disabled={!!busy}
                onClick={() => decide(card, "revoke")}>
                Revoke
              </button>
            </div>
          ))}
        </div>
      )}
      {receipts.length > 0 && (
        <div className={styles.allowedList}>
          <span>Recent egress calls</span>
          {receipts.slice(0, 10).map((r) => (
            <div key={r.id} className={styles.allowedRow}>
              <code>{r.host}:{r.port}</code>
              <span>{r.agent} · {r.task_name} · {r.outcome}</span>
            </div>
          ))}
        </div>
      )}
      {pending.length > 1 && (
        <div className={styles.toolbar}>
          <label>
            <input type="checkbox" checked={allChecked} disabled={!!busy}
              aria-label="Select all pending requests"
              ref={(node) => { if (node) node.indeterminate = checked.length > 0 && !allChecked; }}
              onChange={() => setSelected(allChecked ? [] : pending.map((r) => r.id))} />
            {checked.length ? `${checked.length} selected` : "Select all"}
          </label>
          {checked.length > 0 && (
            <button type="button" className="button ghost danger-text" disabled={!!busy}
              onClick={() => apply("dismiss", checked)}>
              <X aria-hidden="true" /> {busy === "dismiss" ? "Dismissing…" : "Dismiss selected"}
            </button>
          )}
          <button type="button" className="button accent" disabled={!!busy || !drafts.length}
            onClick={() => apply("save", drafts)}>
            {busy === "save" ? "Saving…" : checked.length ? "Save selected" : "Save all"}
            {drafts.length > 0 && ` (${drafts.length})`}
          </button>
        </div>
      )}
      {taskError && <Retry error={taskError} retry={() => retry(n => n + 1)} />}
      {!taskError && !error && !pending.length && !cards.length && <p className={styles.proxyNote}>No pending requests in this environment.</p>}
      {error && <Retry error={error} retry={()=>retry(n=>n+1)}/>}
      {pending.map((r) => (
        <form
          key={r.id}
          onSubmit={(e) => {
            e.preventDefault();
            apply(r.filled ? "approve" : "save", [r]);
          }}
        >
          <div className={styles.identity}>
            {pending.length > 1 && (
              <input type="checkbox" aria-label={`Select ${r.key_name} from ${r.agent}`}
                checked={selected.includes(r.id)} disabled={!!busy}
                onChange={() => setSelected((ids) => ids.includes(r.id)
                  ? ids.filter((id) => id !== r.id) : [...ids, r.id])} />
            )}
            <div className={styles.keyName}>
              <code>{r.key_name}</code>
              {r.optional && <span className={styles.optional}>Optional</span>}
            </div>
            <div className={styles.requestMeta}>
              <span>{r.agent}</span>
              {(r.description || r.how_to_get) && (
                <button type="button" className={styles.guideToggle}
                  aria-expanded={guide === r.id} aria-controls={`guide-${r.id}`}
                  aria-label={`Setup guide for ${r.key_name}`}
                  onClick={() => setGuide(guide === r.id ? "" : r.id)}>
                  Setup guide <ChevronDown aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
          {!r.filled && (
            <input
              type="password"
              required
              name="value"
              readOnly={!!busy}
              ref={(node) => {
                if (node) fields.current.set(r.id, node);
                else fields.current.delete(r.id);
              }}
              onChange={(e) => {
                const filled = !!e.currentTarget.value;
                setEntered((ids) => filled === ids.includes(r.id) ? ids
                  : filled ? [...ids, r.id] : ids.filter((id) => id !== r.id));
              }}
              autoComplete="new-password"
              aria-label={"Value for " + r.key_name}
              placeholder="Enter missing value"
            />
          )}
          {!r.filled ? (
            <button disabled={!!busy} className="button accent">
              {busy === r.id ? "Saving…" : "Save value"}
            </button>
          ) : (
            <button
              disabled={!!busy}
              className="button secondary"
              type="submit"
            >
              {busy === r.id ? "Updating…" : "Approve runtime"}
            </button>
          )}
          <button
            type="button"
            className="button ghost"
            disabled={!!busy}
            aria-label={"Dismiss " + r.key_name}
            onClick={() => apply("dismiss", [r])}
          >
            <X />
          </button>
          <SetupGuide request={r} expanded={guide === r.id} />
        </form>
      ))}
      {ready.length > 0 && <details className={styles.allowedList}>
        <summary>Completed requests ({ready.length})</summary>
        {ready.length > 1 && <div className={styles.toolbar}>
          <label>
            <input type="checkbox" checked={checkedReady.length === ready.length} disabled={!!busy}
              aria-label="Select all completed requests"
              ref={node => { if (node) node.indeterminate = !!checkedReady.length && checkedReady.length < ready.length; }}
              onChange={event => setSelectedReady(event.target.checked ? ready.map(r => r.id) : [])} />
            {checkedReady.length ? `${checkedReady.length} selected` : "Select all completed"}
          </label>
          {!!checkedReady.length && <button type="button" className="button ghost danger-text" disabled={!!busy}
            onClick={() => apply("dismiss", checkedReady)}>Dismiss selected</button>}
        </div>}
        {ready.map(r => <div className={styles.allowedRow} key={r.id}>
          {ready.length > 1 && <input type="checkbox" aria-label={`Select completed ${r.key_name} from ${r.agent}`}
            disabled={!!busy} checked={selectedReady.includes(r.id)}
            onChange={() => setSelectedReady(ids => ids.includes(r.id) ? ids.filter(id => id !== r.id) : [...ids, r.id])} />}
          <code>{r.key_name}</code>
          {r.optional && <span className={styles.optional}>Optional</span>}
          <span>{r.agent} · {r.authorized ? "Runtime approved" : "Ready"}</span>
          {(r.description || r.how_to_get) && <button type="button" className={styles.guideToggle}
            aria-expanded={guide === r.id} aria-controls={`guide-${r.id}`} aria-label={`Setup guide for ${r.key_name}`}
            onClick={() => setGuide(guide === r.id ? "" : r.id)}>Setup guide <ChevronDown aria-hidden="true" /></button>}
          <button type="button" className="button ghost danger-text" disabled={!!busy}
            aria-label={`Dismiss ${r.key_name} from ${r.agent}`}
            onClick={() => apply("dismiss", [r])}>Dismiss</button>
          <SetupGuide request={r} expanded={guide === r.id} />
        </div>)}
      </details>}
    </section>
  );
}

function SetupGuide({ request, expanded }: { request: Request; expanded: boolean }) {
  if (!request.description && !request.how_to_get) return null;
  return <dl id={`guide-${request.id}`} className={styles.guide} hidden={!expanded}>
    {request.description && <div><dt>What it’s for</dt><dd>{request.description}</dd></div>}
    {request.how_to_get && <div><dt>How to get it</dt><dd>{request.how_to_get}</dd></div>}
  </dl>;
}
