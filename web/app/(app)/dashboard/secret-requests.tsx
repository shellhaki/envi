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
  const [attempt, retry] = useState(0);
  const [error, setError] = useState("");
  const [guide, setGuide] = useState("");
  const [busy, setBusy] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [entered, setEntered] = useState<string[]>([]);
  const fields = useRef(new Map<string, HTMLInputElement>());
  const url = "/environments/" + env + "/placeholders";
  useEffect(() => {
    if (busy) return;
    let active = true;
    let pending = false;
    const refresh = () => {
      if (document.hidden || pending) return;
      pending = true;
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
  }, [api, url, revision, busy, attempt]);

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
  const required = rows.filter((r) => !r.optional);
  const waiting = required.filter((r) => !r.filled || (r.runtime && !r.authorized));
  if (!rows.length && !error) return null;
  return (
    <section className={styles.requests}>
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
  );
}
