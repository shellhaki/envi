"use client";
import { Challenge, Verification } from "./verification";
import { FormEvent, useCallback, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { useRouter } from "next/navigation";
export default function AuthForm({ next }: { next?: string }) {
  const router = useRouter();
  const [email, setEmail] = useState(""); const [code, setCode] = useState(""); const [sent, setSent] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const submittingRef = useRef(false);
  const focusedField = useRef<HTMLInputElement | null>(null);
  // Focus on mount without the browser scroll jump autoFocus causes.
  const focusOnMount = useCallback((el: HTMLInputElement | null) => {
    if (el && focusedField.current !== el) { focusedField.current = el; el.focus({ preventScroll: true }); }
  }, []);
  async function submit(event: FormEvent) {
    event.preventDefault();
    // Lock synchronously: a second Enter/click before the busy render lands must not resubmit a single-use code.
    if (submittingRef.current) return;
    submittingRef.current = true;
    setBusy(true); setError("");
    try {
      const response = await fetch(sent ? "/api/auth/verify" : "/api/auth/request", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sent ? { email, code } : { email }) });
      await response.json().catch(() => ({}));
      if (!response.ok) { submittingRef.current = false; setError(sent ? "That code didn't work. Check it and try again." : "Couldn't send a code. Check your email address and try again."); setBusy(false); return; }
      // Deliberately stays busy through the navigation: re-enabling the button
      // here invites a second submit on a slow connection, and the code is
      // single-use, so the retry would fail with "invalid or expired".
      if (sent) { router.push(next || "/dashboard"); router.refresh(); return; }
      submittingRef.current = false; setSent(true); setBusy(false);
    } catch {
      // A throwing fetch (offline, DNS, timeout) would otherwise leave the
      // button stuck disabled on "Working..." with nothing explaining why.
      submittingRef.current = false;
      setError("Couldn't reach Envi. Check your connection and try again.");
      setBusy(false);
    }
  }
  const form = <form className="auth-form" onSubmit={submit}>
    {sent ? <Challenge value={code} change={setCode} busy={busy} error={error}/> :
      <label>Email address<input ref={focusOnMount} required type="email" inputMode="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@company.com" aria-invalid={Boolean(error)} aria-describedby={error ? "auth-error" : undefined}/></label>}
    <p id={error ? "auth-error" : undefined} role={error ? "alert" : undefined} className="form-error auth-error-slot">{error}</p>
    <button className="button accent large" disabled={busy} aria-busy={busy}>{busy ? "Working..." : sent ? "Verify and continue" : "Send login code"}{busy ? <span className="spinner" /> : <ArrowRight />}</button>
    {sent && <button type="button" className="link-button" onClick={() => { setSent(false); setCode(""); }}>Use another email</button>}
  </form>;
  return sent ? <Verification title="Check your email" email={email} busy={busy}
    cancel={() => { setSent(false); setCode(""); setError(""); }}>{form}</Verification> : form;
}
