"use client";
import { FormEvent, useState } from "react";
import Link from "next/link";
import RecoveryKey from "@/components/recovery-key";
import { MIN_PASSWORD_LENGTH, newPassword, postJson } from "@/lib/password";

// RecoverForm resets a forgotten password. With the recovery key, everything stays as it was; without it,
// the person gets a new key and teammates share each project with them again.
export default function RecoverForm() {
  const [step, setStep] = useState<"email" | "reset">("email");
  const [email, setEmail] = useState(""); const [code, setCode] = useState("");
  const [recoveryKey, setRecoveryKey] = useState(""); const [twoFactor, setTwoFactor] = useState("");
  const [password, setPassword] = useState(""); const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const [newKey, setNewKey] = useState(""); const [finished, setFinished] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault(); setError("");
    if (step === "reset") {
      if (password.length < MIN_PASSWORD_LENGTH) { setError(`Use at least ${MIN_PASSWORD_LENGTH} characters.`); return; }
      if (password !== repeat) { setError("The passwords don't match."); return; }
    }
    setBusy(true);
    try {
      if (step === "email") {
        await postJson("/api/auth/recover/start", { email });
        setStep("reset");
      } else {
        const fields = await newPassword(password);
        const reply = await postJson<{ recovery_key: string }>("/api/auth/recover", { email, code, recovery_key: recoveryKey, two_factor_code: twoFactor, ...fields });
        setPassword(""); setRepeat(""); setNewKey(reply.recovery_key);
      }
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }

  if (finished) return <><p>Your password is reset and every device was signed out.</p><Link className="button accent large" href="/auth">Sign in</Link></>;
  if (newKey) return <RecoveryKey value={newKey} onDone={() => setFinished(true)} doneLabel="Continue to sign in" />;
  return <form className="auth-form" onSubmit={submit}>
    {step === "email" ? <>
      <p>We&apos;ll email you a code. You&apos;ll also need your recovery key to keep access to your secrets.</p>
      <label>Email address<input autoFocus required type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
    </> : <>
      <p>If {email} has a password, a code is on its way.</p>
      <label>Code from your email<input autoFocus required inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} /></label>
      <label>Recovery key<input autoComplete="off" spellCheck={false} value={recoveryKey} onChange={(e) => setRecoveryKey(e.target.value)} placeholder="ABCD-EFGH-..." /></label>
      {!recoveryKey && <p className="form-note">Without your recovery key you get a new key: teammates share their projects with you again when they next open them, and secrets only you could open are lost.</p>}
      <label>Authenticator or recovery code (if two-step sign-in is on)<input autoComplete="one-time-code" value={twoFactor} onChange={(e) => setTwoFactor(e.target.value)} /></label>
      <label>New password<input required minLength={MIN_PASSWORD_LENGTH} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
      <label>Repeat it<input required minLength={MIN_PASSWORD_LENGTH} type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} /></label>
    </>}
    {error && <p className="form-error">{error}</p>}
    <button className="button accent large" disabled={busy}>{busy ? "Working..." : step === "email" ? "Email me a code" : "Reset password"}{busy && <span className="spinner" />}</button>
    <Link className="text-link" href="/auth">Back to sign-in</Link>
  </form>;
}
