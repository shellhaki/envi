"use client";
import { useNotify } from "@/components/toast";
import { FormEvent, useRef, useState } from "react";
import FormDialog from "@/components/form-dialog";
import { KeyRound } from "lucide-react";
import { api } from "@/lib/api";

type ErrorField = "current" | "new" | "repeat" | null;

// Changing your own password on a self-hosted instance. The current one is required.
export default function ChangePassword() {
  const [open, setOpen] = useState(false);
  return <div className="settings-row">
    <span className="settings-row-icon"><KeyRound aria-hidden="true" /></span>
    <span className="settings-row-text">
      <strong>Password</strong>
      <small>Contact your administrator if you need a reset.</small>
    </span>
    <div className="settings-row-action">
      <button type="button" className="button secondary" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        Change password
      </button>
    </div>
    {open && <PasswordDialog close={() => setOpen(false)} />}
  </div>;
}

function PasswordDialog({ close }: {close: () => void}) {
  const [current, setCurrent] = useState(""); const [next, setNext] = useState(""); const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const notify = useNotify();
  const [mismatch, setMismatch] = useState(false);
  const [errorField, setErrorField] = useState<ErrorField>(null);
  const currentRef = useRef<HTMLInputElement>(null);
  const newRef = useRef<HTMLInputElement>(null);
  const repeatRef = useRef<HTMLInputElement>(null);

  // Typing in a field clears the stale error (and its aria wiring) that described it.
  function clearError() { setError(""); setErrorField(null); }

  async function submit(event: FormEvent) {
    event.preventDefault(); setError(""); setErrorField(null); setMismatch(false);
    if (next !== repeat) {
      setError("The new passwords don't match."); setMismatch(true); setErrorField("repeat");
      repeatRef.current?.focus();
      return;
    }
    setBusy(true);
    try {
      await api("/me/password", { method: "POST", body: JSON.stringify({ current_password: current, new_password: next }) });
      notify("Password changed.");
      close();
    } catch (e) {
      const message = (e as Error).message;
      setMismatch(false);
      const field: Exclude<ErrorField, null> = /match|repeat/i.test(message) ? "repeat" : /new password/i.test(message) ? "new" : "current";
      setError(message); setErrorField(field);
      ({ current: currentRef, new: newRef, repeat: repeatRef }[field]).current?.focus();
    }
    setBusy(false);
  }
  return <FormDialog title="Change password" busy={busy} close={close}>
    <form className="password-form" onSubmit={submit}>
    <label htmlFor="cp-current">Current password<input data-initial-focus ref={currentRef} id="cp-current" required type="password" autoComplete="current-password" aria-invalid={errorField === "current" && error ? true : undefined} aria-describedby={errorField === "current" && error ? "cp-error" : undefined} value={current} onChange={(e) => { setCurrent(e.target.value); clearError(); }} /></label>
    <label htmlFor="cp-new">New password<input ref={newRef} id="cp-new" required minLength={10} type="password" autoComplete="new-password" aria-invalid={errorField === "new" && error ? true : undefined} aria-describedby={errorField === "new" && error ? "cp-new-hint cp-error" : "cp-new-hint"} value={next} onChange={(e) => { setNext(e.target.value); setMismatch(false); clearError(); }} /><small id="cp-new-hint" className="form-note">At least 10 characters, different from your current password.</small></label>
    <label htmlFor="cp-repeat">Repeat new password<input ref={repeatRef} id="cp-repeat" required minLength={10} type="password" autoComplete="off" aria-invalid={(mismatch || errorField === "repeat") && error ? true : undefined} aria-describedby={(mismatch || errorField === "repeat") && error ? "cp-error" : undefined} value={repeat} onChange={(e) => { setRepeat(e.target.value); setMismatch(false); clearError(); }} /></label>
    {error && <p id="cp-error" className="form-error" role="alert">{error}</p>}
    <button className="button accent large" disabled={busy}>{busy ? "Saving..." : "Change password"}</button>
    </form>
  </FormDialog>;
}