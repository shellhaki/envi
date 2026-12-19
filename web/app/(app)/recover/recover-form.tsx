"use client";
import { FormEvent, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, TriangleAlert } from "lucide-react";
import RecoveryKey from "@/components/recovery-key";
import PasswordFields from "@/components/security/password-fields";
import { MIN_PASSWORD_LENGTH, newPassword, postJson } from "@/lib/password";

type InvalidField = "email" | "code" | "recoveryKey" | "both" | null;

const STEP2_ERROR = "That code or recovery key didn't work. Check both and try again.";
const STEP1_ERROR = "Couldn't send a code. Check your email address and try again.";
// postJson's local connection message (lib/password.ts): safe to show, says nothing about the account.
const CONNECTION_ERROR = "Couldn't reach Envi. Check your connection and try again.";

// RecoverForm resets a forgotten password. With the recovery key, everything stays as it was; without it,
// the person gets a new key and teammates share each project with them again. The page heading renders
// here (per step/state) so the new-key and finished states have a single focused heading.
export default function RecoverForm() {
  const [step, setStep] = useState<"email" | "reset">("email");
  const [email, setEmail] = useState(""); const [code, setCode] = useState("");
  const [recoveryKey, setRecoveryKey] = useState("");
  const [password, setPassword] = useState(""); const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const [invalid, setInvalid] = useState<InvalidField>(null);
  const [newKey, setNewKey] = useState(""); const [finished, setFinished] = useState(false);
  const submittingRef = useRef(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const recoveryKeyRef = useRef<HTMLInputElement>(null);

  // Inputs are disabled while busy, so focus must wait for the re-render that re-enables them.
  function focusWhenEnabled(ref: { current: HTMLInputElement | null }) {
    window.requestAnimationFrame(() => ref.current?.focus());
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    // Lock synchronously: a second Enter/click before the busy render lands must not resubmit.
    if (submittingRef.current) return;
    submittingRef.current = true;
    setError(""); setInvalid(null);
    if (step === "reset") {
      if (password.length < MIN_PASSWORD_LENGTH) { submittingRef.current = false; setError(`Use at least ${MIN_PASSWORD_LENGTH} characters.`); return; }
      if (password !== repeat) { submittingRef.current = false; setError("The passwords don't match."); return; }
    }
    setBusy(true);
    try {
      if (step === "email") {
        await postJson("/api/auth/recover/start", { email });
        setStep("reset");
      } else {
        const fields = await newPassword(password);
        const reply = await postJson<{ recovery_key: string }>("/api/auth/recover", { email, code, recovery_key: recoveryKey, two_factor_code: "", ...fields });
        setPassword(""); setRepeat(""); setNewKey(reply.recovery_key);
      }
    } catch (e) {
      if (step === "email") { setInvalid("email"); focusWhenEnabled(emailRef); setError((e as Error).message === CONNECTION_ERROR ? CONNECTION_ERROR : STEP1_ERROR); }
      else {
        // Step-2 failures are a distinguishing oracle if the server text is
        // shown or parsed: an attacker with one factor could tell which
        // factor failed. Always show one generic message, mark both fields
        // invalid, and focus the first field, whatever the server said.
        setError(STEP2_ERROR);
        setInvalid("both");
        focusWhenEnabled(codeRef);
      }
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  }

  if (finished) return <><h1 className="recover-finished-title" tabIndex={-1} autoFocus>Password reset</h1><p role="status">Your password is reset and every device was signed out.</p><Link className="button accent large" href="/auth">Sign in</Link></>;
  if (newKey) return <><h1 className="recover-new-key-title" tabIndex={-1} autoFocus>Your new recovery key</h1><RecoveryKey value={newKey} onDone={() => setFinished(true)} doneLabel="Continue to sign in" /></>;
  return <>
    {step === "email" ? <><span className="kicker">Forgot your password</span><h1>Reset your password</h1></> : <h1>Reset your password</h1>}
    <form className="auth-form" onSubmit={submit} aria-busy={busy}>
    {step === "email" ? <>
      <p className="auth-intro">We&apos;ll email you a code. You&apos;ll also need your recovery key to keep access to your secrets.</p>
      <label>Email address<input ref={emailRef} autoFocus required type="email" autoComplete="email" disabled={busy} aria-invalid={invalid === "email"} aria-describedby={invalid === "email" && error ? "form-error" : undefined} value={email} onChange={(e) => { setEmail(e.target.value); if (invalid === "email") setInvalid(null); }} /></label>
    </> : <>
      <p className="auth-intro"><span className="kicker">Step 2 of 2</span><br />If <span className="recover-email">{email}</span> has a password, a code is on its way.</p>
      <button type="button" className="text-link recover-change-email" disabled={busy} onClick={() => { setStep("email"); setCode(""); setError(""); setInvalid(null); }}>Use a different email address</button>
      <label>Code from your email<input ref={codeRef} autoFocus required inputMode="numeric" autoComplete="one-time-code" disabled={busy} aria-invalid={invalid === "code" || invalid === "both"} aria-describedby={(invalid === "code" || invalid === "both") && error ? "form-error" : undefined} value={code} onChange={(e) => { setCode(e.target.value); if (invalid === "code" || invalid === "both") setInvalid(null); }} /></label>
      <label>Recovery key<input ref={recoveryKeyRef} autoComplete="off" spellCheck={false} disabled={busy} aria-invalid={invalid === "recoveryKey" || invalid === "both"} aria-describedby={(invalid === "recoveryKey" || invalid === "both") && error ? "recovery-key-note form-error" : "recovery-key-note"} value={recoveryKey} onChange={(e) => { setRecoveryKey(e.target.value); if (invalid === "recoveryKey" || invalid === "both") setInvalid(null); }} placeholder="ABCD-EFGH-..." /></label>
      <p id="recovery-key-note" className="recover-loss-note" role="note"><TriangleAlert aria-hidden="true" /><span>Without your recovery key you get a new key: teammates share their projects with you again when they next open them, and secrets only you could open are lost.</span></p>
      <PasswordFields value={password} repeat={repeat} onChange={setPassword} onRepeat={setRepeat} autoFocus={false} />
    </>}
    <div className="recover-error-row">
      {error && <p id="form-error" role="alert" className="form-error recover-error"><AlertCircle aria-hidden="true" /><span>{error}</span></p>}
    </div>
    <button className="button accent large" disabled={busy}>{busy ? step === "email" ? "Sending code..." : "Resetting password..." : step === "email" ? "Email me a code" : "Reset password"}{busy && <span className="spinner" aria-hidden="true" />}</button>
    <Link className="text-link recover-back" href="/auth">Back to sign-in</Link>
    </form>
  </>;
}