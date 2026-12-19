"use client";

import { useRef, useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import Sheet from "@/components/sheet";

export function useBusinessAction(onSuccess: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const pending = useRef(false);

  async function send<T>(path: string, method: string, body: object | undefined, message: string, done?: (value: T) => void) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await api<T>(path, { method, body: body && JSON.stringify(body) });
      done?.(response);
      setNotice(message);
      onSuccess();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not save the change.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return { send, busy, error, notice, clear: () => { setError(""); setNotice(""); } };
}

export function BusinessFeedback({ error, notice }: { error?: string; notice?: string }) {
  return <>
    {error && <p role="alert" className="form-error">{error}</p>}
    <div className="vb-notice" role="status">{notice}</div>
  </>;
}

export function BusinessCreate({ button, title, field, endpoint, onSaved }: {
  button: string; title: string; field: string; endpoint: string; onSaved: (data: { id: string }) => void;
}) {
  const [open, setOpen] = useState(false);
  const action = useBusinessAction(() => {});
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = new FormData(event.currentTarget).get("name");
    void action.send<{ id: string }>(endpoint, "POST", { name }, "", data => { setOpen(false); onSaved(data); });
  }
  return <>
    <button type="button" className="button accent" onClick={() => { action.clear(); setOpen(true); }}>{button}</button>
    {open && <Sheet title={title} busy={action.busy} onClose={() => setOpen(false)}>
      <form className="vw-editor" onSubmit={save}>
        <label>{field}<input name="name" required maxLength={80} autoFocus /></label>
        <BusinessFeedback error={action.error} />
        <button className="button accent" disabled={action.busy}>{action.busy ? "Saving…" : "Create"}</button>
      </form>
    </Sheet>}
  </>;
}

export function BusinessLoading({ error, next, retry }: {
  error?: { message: string; signedOut: boolean }; next: string; retry: () => void;
}) {
  if (!error) return <p role="status">Loading Business…</p>;
  return <>
    <p role="alert">{error.message}</p>
    {error.signedOut
      ? <a className="button accent" href={"/auth?next=" + encodeURIComponent("/vault/app" + next)}>Sign in to Envi</a>
      : <button type="button" className="button secondary" onClick={retry}>Try again</button>}
  </>;
}
