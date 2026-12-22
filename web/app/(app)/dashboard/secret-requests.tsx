"use client";
import { Retry, list } from "./resource";
import { useConfirmation } from "@/components/confirmation";
import { useNotify } from "@/components/toast";
import { useState, useEffect, useRef } from "react";
import { ChevronDown, KeyRound, X } from "@/components/icons";
import styles from "./requests.module.css";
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
  env: string;
  revision: number;
  api: <T>(url: string, init?: RequestInit) => Promise<T>;
  reload: () => void;
};
export default function SecretRequests({ env, revision, api, reload }: Props) {
  const ask = useConfirmation();
  const notify = useNotify();
  const [rows, setRows] = useState<Request[]>([]);
  const [cards, setCards] = useState<TaskCard[]>([]);
  const [allowed, setAllowed] = useState<TaskCard[]>([]);
  const [receipts, setReceipts] = useState<{id:string;agent:string;task_name:string;host:string;port:number;outcome:string}[]>([]);
  const [attempt, retry] = useState(0);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [guide, setGuide] = useState("");
  const [busy, setBusy] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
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
      api<{ pending: TaskCard[]; allowed: TaskCard[]; egress_receipts?: typeof receipts }>(cardsUrl)
        .then((data) => {
          if (active) {
            setCards(list(data.pending));
            setAllowed(list(data.allowed));
            setReceipts(list(data.egress_receipts ?? []));
          }
        })
        .catch(() => {});
      api<Request[]>(url)
        .then((data) => {
          if (active) {
            setRows(list(data));
            const ids = new Set(data.map((r) => r.id));
            setSelected((old) => data.length > 1 ? old.filter((id) => ids.has(id)) : []);
            setEntered((old) => old.filter((id) => data.some((r) => r.id === id && !r.filled)));
            setError("");
          }
        })
        .catch((e) => {
          if (active && e.status !== 403)
            setError(e.message || "Could not refresh agent requests.");
        })
        .finally(() => {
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

  const checked = rows.filter((r) => selected.includes(r.id));
  const drafts = (checked.length ? checked : rows).filter((r) => !r.filled && entered.includes(r.id));
  const allChecked = rows.length > 0 && checked.length === rows.length;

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

  const required = rows.filter((r) => !r.optional);
  const waiting = required.filter((r) => !r.filled || (r.runtime && !r.authorized));
  if (!rows.length && !cards.length && !allowed.length && !receipts.length && !error) return null;
  const complete = rows.length > 0 && rows.every(r => r.filled && (!r.runtime || r.authorized)) && !cards.length && !error;
  return (
    <>
      {complete && <button className="completed-requests" type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? "Hide" : "Show"} completed requests ({rows.length})
      </button>}
      <section className={styles.requests} hidden={complete && !expanded}>
      <header>
        <KeyRound />
        <strong>Agent requests</strong>
        {required.length ? (
          <>
            <span>{required.length - waiting.length} of {required.length} required ready</span>
            <progress aria-label="Required secrets ready" value={required.length - waiting.length} max={required.length} />
          </>
        ) : <span>All optional</span>}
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
      {rows.length > 1 && (
        <div className={styles.toolbar}>
          <label>
            <input type="checkbox" checked={allChecked} disabled={!!busy}
              aria-label="Select all requests"
              ref={(node) => { if (node) node.indeterminate = checked.length > 0 && !allChecked; }}
              onChange={() => setSelected(allChecked ? [] : rows.map((r) => r.id))} />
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
      {error && <Retry error={error} retry={()=>retry(n=>n+1)}/>}
      {rows.map((r) => (
        <form
          key={r.id}
          onSubmit={(e) => {
            e.preventDefault();
            apply(r.filled ? "approve" : "save", [r]);
          }}
        >
          <div className={styles.identity}>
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
      {rows.length > 1 && (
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
          ) : r.runtime && !r.authorized ? (
            <button
              disabled={!!busy}
              className="button secondary"
              type="submit"
            >
              {busy === r.id ? "Updating…" : "Approve runtime"}
            </button>
          ) : (
            <span>{r.authorized ? "Runtime approved" : "Ready"}</span>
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
          {(r.description || r.how_to_get) && (
            <dl id={`guide-${r.id}`} className={styles.guide} hidden={guide !== r.id}>
              {r.description && <div><dt>What it’s for</dt><dd>{r.description}</dd></div>}
              {r.how_to_get && <div><dt>How to get it</dt><dd>{r.how_to_get}</dd></div>}
            </dl>
          )}
        </form>
      ))}
    </section>
    </>
  );
}
