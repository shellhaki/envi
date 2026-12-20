"use client";
import { useState, useEffect } from "react";
import { KeyRound, X } from "@/components/icons";
import styles from "./requests.module.css";
type Request = {
  id: string;
  key_name: string;
  description: string;
  agent: string;
  runtime: boolean;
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
  const [rows, setRows] = useState<Request[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [change, setChange] = useState(0);
  const url = "/environments/" + env + "/placeholders";
  useEffect(() => {
    let active = true;
    let pending = false;
    const refresh = () => {
      if (document.hidden || pending) return;
      pending = true;
      api<Request[]>(url)
        .then((data) => {
          if (active) {
            setRows(data);
            setError((old) =>
              old === "Could not refresh agent requests." ? "" : old,
            );
          }
        })
        .catch((e) => {
          if (active && e.status !== 403)
            setError("Could not refresh agent requests.");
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
  }, [api, url, revision, change]);
  async function save(id: string, body: { existing?: boolean; value?: FormDataEntryValue | null; runtime?: boolean; dismiss?: boolean }) {
    setBusy(id);
    setError("");
    try {
      await api(url, { method: "POST", body: JSON.stringify({ id, ...body }) });
      if ("value" in body && !body.existing) reload();
      else setChange((n) => n + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  const waiting = rows.filter((r) => !r.filled || (r.runtime && !r.authorized));
  if (!rows.length && !error) return null;
  return (
    <section className={styles.requests}>
      <header>
        <KeyRound />
        <strong>Agent requests</strong>
        <span>
          {rows.length - waiting.length} of {rows.length} ready
        </span>
        <progress value={rows.length - waiting.length} max={rows.length || 1} />
      </header>
      {error && <p role="alert">{error}</p>}
      {rows.map((r) => (
        <form
          key={r.id}
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            save(r.id, {
              value: f.get("value"),
              runtime: r.filled || f.has("runtime"),
              existing: r.filled,
            });
          }}
        >
          <div>
            <code>{r.key_name}</code>
            <p>
              {r.agent} · {r.description || "Requested for setup"}
            </p>
          </div>
          {!r.filled && (
            <input
              type="password"
              required
              name="value"
              autoComplete="new-password"
              aria-label={"Value for " + r.key_name}
              placeholder="Enter missing value"
            />
          )}
          {r.runtime && !r.filled && (
            <label>
              <input type="checkbox" name="runtime" />
              Allow this session’s task code to read this value
            </label>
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
              onClick={(e) => {
                if (
                  !confirm(
                    "Allow this agent session’s task code to read the saved value?",
                  )
                )
                  e.preventDefault();
              }}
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
            onClick={() => {
              if (
                confirm(
                  "Remove this request and its runtime access? The saved secret stays.",
                )
              )
                save(r.id, { dismiss: true });
            }}
          >
            <X />
          </button>
        </form>
      ))}
    </section>
  );
}
