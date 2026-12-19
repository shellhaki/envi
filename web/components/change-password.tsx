"use client";
import { FormEvent, useRef, useState } from "react";
import { api } from "@/lib/api";

type ErrorField = "current" | "new" | "repeat" | null;

// Changing your own password on a self-hosted instance. The current one is required.
export default function ChangePassword() {
  const [current, setCurrent] = useState(""); const [next, setNext] = useState(""); const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [done, setDone] = useState(false);
  const [mismatch, setMismatch] = useState(false);
  const [errorField, setErrorField] = useState<ErrorField>(null);
  const currentRef = useRef<HTMLInputElement>(null);
  const newRef = useRef<HTMLInputElement>(null);
  const repeatRef = useRef<HTMLInputElement>(null);

  // Typing in a field clears the stale error (and its aria wiring) that described it.
  function clearError() { setError(""); setErrorField(null); }

  async function submit(event: FormEvent) {
    event.preventDefault(); setError(""); setErrorField(null); setDone(false); setMismatch(false);
    if (next !== repeat) {
      setError("The new passwords don't match."); setMismatch(true); setErrorField("repeat");
      repeatRef.current?.focus();
      return;
    }
    setBusy(true);
    try {
      await api("/me/password", { method: "POST", body: JSON.stringify({ current_password: current, new_password: next }) });
      setCurrent(""); setNext(""); setRepeat(""); setDone(true);
    } catch (e) {
      const message = (e as Error).message;
      setMismatch(false);
      const field: Exclude<ErrorField, null> = /match|repeat/i.test(message) ? "repeat" : /new password/i.test(message) ? "new" : "current";
      setError(message); setErrorField(field);
      ({ current: currentRef, new: newRef, repeat: repeatRef }[field]).current?.focus();
    }
    setBusy(false);
  }
  return <form className="password-form" onSubmit={submit}>
    <label htmlFor="cp-current">Current password<input ref={currentRef} id="cp-current" required type="password" autoComplete="current-password" aria-invalid={errorField === "current" && error ? true : undefined} aria-describedby={errorField === "current" && error ? "cp-error" : undefined} value={current} onChange={(e) => { setCurrent(e.target.value); clearError(); }} /></label>
    <label htmlFor="cp-new">New password<input ref={newRef} id="cp-new" required minLength={10} type="password" autoComplete="new-password" aria-invalid={errorField === "new" && error ? true : undefined} aria-describedby={errorField === "new" && error ? "cp-new-hint cp-error" : "cp-new-hint"} value={next} onChange={(e) => { setNext(e.target.value); setMismatch(false); clearError(); }} /><small id="cp-new-hint" className="form-note">At least 10 characters, different from your current password.</small></label>
    <label htmlFor="cp-repeat">Repeat new password<input ref={repeatRef} id="cp-repeat" required minLength={10} type="password" autoComplete="off" aria-invalid={(mismatch || errorField === "repeat") && error ? true : undefined} aria-describedby={(mismatch || errorField === "repeat") && error ? "cp-error" : undefined} value={repeat} onChange={(e) => { setRepeat(e.target.value); setMismatch(false); clearError(); }} /></label>
    {error && <p id="cp-error" className="form-error" role="alert">{error}</p>}
    {done && <p className="form-success" role="status">Password changed.</p>}
    <button className="button primary large" disabled={busy}>{busy ? "Saving..." : "Change password"}</button>
  </form>;
}