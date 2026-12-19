"use client";
import { FormEvent, useCallback, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { useRouter } from "next/navigation";

// Sign-in for a self-hosted instance: email and password, checked against the server's users file.
export default function PasswordForm({ next }: { next?: string }) {
  const router = useRouter();
  const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const submittingRef = useRef(false);
  const focusedField = useRef<HTMLInputElement | null>(null);
  // Focus on mount without the browser scroll jump autoFocus causes.
  const focusOnMount = useCallback((el: HTMLInputElement | null) => {
    if (el && focusedField.current !== el) { focusedField.current = el; el.focus({ preventScroll: true }); }
  }, []);
  async function submit(event: FormEvent) {
    event.preventDefault();
    // Lock synchronously: a second Enter/click before the busy render lands must not resubmit.
    if (submittingRef.current) return;
    submittingRef.current = true;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/auth/password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
      await response.json().catch(() => ({}));
      // Generic on purpose: the server's text can distinguish "no such user"
      // from "wrong password", which is an account-enumeration oracle.
      if (!response.ok) { submittingRef.current = false; setError("Email or password didn't work. Check both and try again."); setBusy(false); return; }
      router.push(next || "/dashboard"); router.refresh();
    } catch {
      submittingRef.current = false;
      setError("Couldn't reach Envi. Check your connection and try again.");
      setBusy(false);
    }
  }
  return <form className="auth-form" onSubmit={submit}>
    <label>Email address<input ref={focusOnMount} required type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" aria-invalid={Boolean(error)} aria-describedby={error ? "auth-error" : undefined} /></label>
    <label>Password<input required type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={Boolean(error)} aria-describedby={error ? "auth-error" : undefined} /></label>
    <p id={error ? "auth-error" : undefined} role={error ? "alert" : undefined} className="form-error auth-error-slot">{error}</p>
    <button className="button accent large" disabled={busy} aria-busy={busy}>{busy ? "Signing in..." : "Sign in"}{busy ? <span className="spinner" /> : <ArrowRight />}</button>
  </form>;
}
