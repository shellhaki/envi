"use client";

import FormDialog from "@/components/form-dialog";

import { useState } from "react";
import { Search } from "lucide-react";
import dialog from "@/components/confirmation.module.css";
import { api } from "@/lib/api";
import { useNotify } from "@/components/toast";

export type Option = { id: string; name: string; reason?: string | null };
export function post<T>(body: object, signal?: AbortSignal) {
  return api<T>("/integrations/vercel", { method: "POST", body: JSON.stringify(body), signal });
}

export function Review({
  scope,
  items,
  mapping,
  environment,
  installation,
  close,
  refresh,
}: {
  scope: string;
  items: Option[];
  mapping?: string;
  environment?: string;
  installation: string;
  close: () => void;
  refresh: () => Promise<void>;
}) {
  const [filter, setFilter] = useState("");
  const [selection, setSelection] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const notify = useNotify();
  const visible = items.filter((item) => item.name.toLowerCase().includes(filter.trim().toLowerCase()));
  const available = visible.filter((v) => !v.reason);
  const all =
    available.length > 0 &&
    (available.every((v) => selection.includes(v.id)) ||
      (selection.length === 25 && available.some((v) => selection.includes(v.id))));
  const noun = mapping ? "variable" : "project";
  async function save() {
    setBusy(true);
    try {
      await post(
        mapping
          ? { action: "import", mapping, environment, keys: selection }
          : { action: "addProjects", installation, projects: selection },
      );
      notify(`Imported ${selection.length} ${noun}${selection.length === 1 ? "" : "s"}`);
      await refresh();
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Import failed. Please try again.");
      setBusy(false);
    }
  }
  return (
    <FormDialog className="vi-modal" title={mapping ? "Import variables" : "Add projects"} close={close} busy={busy}>
      <p>{scope}</p>
      <p>
        {mapping
          ? "Only missing keys can be added. When sync is on, changes and deletions in Envi also apply to these variables in Vercel."
          : "Choose projects shared with Envi. Sync starts off for every environment."}
      </p>
      {items.length === 0 ? (
        <p>
          {mapping
            ? "No variables found for this target."
            : "All shared projects are already linked. Grant access to more projects in Vercel."}
        </p>
      ) : (
        <>
          {items.length > 6 && (
            <label className="vi-search">
              <Search size={16} />
              <input
                type="search"
                aria-label={"Search " + noun + "s"}
                placeholder={"Search " + noun + "s"}
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            </label>
          )}
          <div className="vi-checks">
            {available.length > 0 && (
              <label>
                <input
                  type="checkbox"
                  checked={all}
                  disabled={busy}
                  onChange={() =>
                    setSelection(
                      all
                        ? selection.filter((id) => !available.some((v) => v.id === id))
                        : [...new Set([...selection, ...available.map((v) => v.id)])].slice(0, 25),
                    )
                  }
                />
                {all ? "Clear visible selection" : "Select visible (up to 25)"}
              </label>
            )}
            {!visible.length && <p>No matches. Try a shorter search.</p>}
            {visible.map((item, i) => (
              <label key={item.id + i}>
                <input
                  type="checkbox"
                  checked={!item.reason && selection.includes(item.id)}
                  disabled={busy || !!item.reason || (!selection.includes(item.id) && selection.length >= 25)}
                  onChange={(e) =>
                    setSelection(
                      e.target.checked ? [...selection, item.id] : selection.filter((id) => id !== item.id),
                    )
                  }
                />
                <code>{item.name}</code>
                {item.reason && <small>{item.reason}</small>}
              </label>
            ))}
          </div>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <div className={dialog.actions}>
        <button className="button secondary" onClick={close} disabled={busy}>
          Cancel
        </button>
        <button className="button accent" disabled={!selection.length || busy} onClick={save}>
          {busy ? "Importing…" : "Import " + (selection.length || "selected")}
        </button>
      </div>
    </FormDialog>
  );
}
