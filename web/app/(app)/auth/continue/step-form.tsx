"use client";
import { FormEvent, useState } from "react";
import CodeInput from "@/components/security/code-input";

const WRONG: Record<string, string> = {
  totp: "That code didn't work. Wait for the next one and try again.",
  key: "That recovery key doesn't match this account.",
};

export default function StepForm({ step }: { step: "totp" | "recovery" }) {
  const [useKey, setUseKey] = useState(step === "recovery");
  const [code, setCode] = useState("");
  const [remember, setRemember] = useState(false);
  const [startingOver, setStartingOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [expired, setExpired] = useState(false);

  async function send(startOver = false) {
    if (busy) return;
    setBusy(true); setError("");
    const response = await fetch("/api/auth/envi/step", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: code.trim(), start_over: startOver, remember_device: remember }),
    }).catch(() => null);
    const reply = await response?.json().catch(() => ({}));
    // Stays busy while the next page loads, so the code isn't sent twice.
    if (response?.ok && reply.to) return window.location.replace(reply.to);
    setBusy(false);
    if (response?.status === 401) return setExpired(true);
    if (response?.status === 429) return setError("Too many tries. Wait 15 minutes, then try again.");
    if (response?.status !== 403) return setError("Couldn't reach Envi. Check your connection and try again.");
    setCode("");
    setError(useKey ? WRONG.key : WRONG.totp);
  }
  const submit = (event: FormEvent) => { event.preventDefault(); void send(); };

  if (expired) return <>
    <h1>This sign-in has expired</h1>
    <a className="button accent large" href="/auth">Sign in again</a>
  </>;

  if (startingOver) return <>
    <h1>Continue without your recovery key?</h1>
    <p>Secrets shared with you come back when a teammate with access next opens them. <strong>Secrets only you could open are lost for good.</strong> Two-step sign-in turns off, and your other devices are signed out.</p>
    <div className="auth-form">
    {error && <p role="alert" className="form-error">{error}</p>}
    <button type="button" className="button danger large" disabled={busy} onClick={() => void send(true)}>{busy ? "Making a new key..." : "Lose those secrets and continue"}</button>
    <button type="button" className="button secondary large" disabled={busy} onClick={() => { setStartingOver(false); setError(""); }}>Go back</button>
    </div>
  </>;

  return <>
    <h1>{step === "recovery" ? "Enter your recovery key" : "Two-step sign-in"}</h1>
    {step === "recovery"
      ? <p>Your password was reset, so your recovery key is needed once to open your secrets.</p>
      : <p>{useKey ? "Using your recovery key turns two-step sign-in off." : "Enter the code from your authenticator app."}</p>}
    <form className="auth-form" onSubmit={submit}>
      {useKey
        ? <label>Recovery key<input autoFocus required autoComplete="off" spellCheck={false} value={code} disabled={busy} onChange={(e) => setCode(e.target.value)} aria-invalid={Boolean(error)} aria-describedby={error ? "auth-error" : undefined} /></label>
        : <CodeInput value={code} onChange={setCode} invalid={Boolean(error)} errorId={error ? "auth-error" : undefined} disabled={busy} />}
      <p id={error ? "auth-error" : undefined} role={error ? "alert" : undefined} className="form-error auth-error-slot">{error}</p>
      {!useKey && <label className="check"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember this browser for 30 days (if you allow it in Settings)</label>}
      <button className="button accent large" disabled={busy || !code}>{busy ? "Checking..." : "Continue"}</button>
      {step === "totp" && <button type="button" className="link-button" disabled={busy} onClick={() => { setUseKey(!useKey); setCode(""); setError(""); }}>{useKey ? "Use an authenticator code" : "Use a recovery key"}</button>}
      {step === "recovery" && <button type="button" className="link-button" disabled={busy} onClick={() => { setStartingOver(true); setError(""); }}>I don&apos;t have my recovery key</button>}
    </form>
  </>;
}
