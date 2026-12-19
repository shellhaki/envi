"use client";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import RecoveryKey from "@/components/recovery-key";
import PasswordFields from "@/components/security/password-fields";
import { derivePasswordKeys, fromBase64Url, MIN_PASSWORD_LENGTH, newPassword, postJson, toBase64Url, type Kdf } from "@/lib/password";

type Step = "email" | "password" | "recovery" | "code" | "totp" | "bridge";

// The QR setup (and its QR library) is only needed at the two-step step: load it then, not on first paint.
const AuthenticatorSetup = dynamic(() => import("@/components/security/authenticator-setup"), {
  loading: () => <div className="authenticator-loading" role="status" aria-live="polite"><span className="spinner" aria-hidden="true" /> Making your key...</div>,
});
// Let the busy label paint before the blocking key derivation starts.
const yieldToPaint = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const STEP_LABELS: Record<Step, string> = { email: "Continue", password: "Create your account", code: "Verify and continue", totp: "Verify and continue", recovery: "Continue", bridge: "Sign in" };

type Done = { signed_in?: boolean; next?: string; challenge?: string; two_factor?: boolean; used_recovery_code?: boolean };

// Email-first sign-in: the address decides the path. A new address chooses a password (which never
// leaves the browser: Argon2id turns it into an auth key and a KEK), proves its inbox with an emailed
// code (the server creates the keys and recovery key only then), saves that recovery key, then enrolls
// two-step sign-in before its first session exists. An existing address proves its inbox with an emailed
// code, then its authenticator only when one is on.
export default function EmailFirstForm({ next, initialEmail = "" }: { next?: string; initialEmail?: string }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>("email");
  const [isNew, setIsNew] = useState(false);
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState(""); const [repeat, setRepeat] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState(""); const [kek, setKek] = useState("");
  const [recoveryKey, setRecoveryKey] = useState("");
  const [secret, setSecret] = useState<{ secret: string; uri: string } | null>(null);
  const [remember, setRemember] = useState(false);
  // Password bridge (legacy accounts): salt/kdf from /auth/start open the password path.
  const [pwParams, setPwParams] = useState<{ salt: string; kdf: Kdf } | null>(null);
  const [bridgePassword, setBridgePassword] = useState("");
  const [busy, setBusy] = useState(""); const [error, setError] = useState("");
  const headRef = useRef<HTMLHeadingElement>(null);
  const submittingRef = useRef(false);
  const focusedField = useRef<HTMLInputElement | null>(null);
  // Focus a freshly mounted field without the browser scroll jump autoFocus causes.
  const focusOnMount = useCallback((el: HTMLInputElement | null) => {
    if (el && focusedField.current !== el) { focusedField.current = el; el.focus({ preventScroll: true }); }
  }, []);
  useEffect(() => {
    if (step === "recovery" || step === "totp" || step === "bridge") headRef.current?.focus({ preventScroll: true });
  }, [step]);

  function finish(reply: Done = {}) {
    // Stays busy through the navigation: codes are single-use, so a second submit would fail.
    if (reply.used_recovery_code) { router.push("/secure-account"); router.refresh(); return; }
    router.push(next || "/dashboard"); router.refresh();
  }

  function reset() {
    submittingRef.current = false; setBusy("");
    setStep("email"); setCode(""); setKek(""); setChallenge("");
    setPassword(""); setRepeat(""); setRecoveryKey(""); setSecret(null); setError("");
    setBridgePassword(""); setPwParams(null);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    // Lock synchronously: a second Enter/click before the busy render lands must not resubmit.
    if (submittingRef.current) return;
    submittingRef.current = true;
    setError("");
    try {
      if (step === "email") {
        setBusy("Checking...");
        const status = await postJson<{ isNew: boolean; password?: boolean; salt?: string; kdf?: Kdf }>("/api/auth/start", { email });
        setIsNew(status.isNew);
        setPwParams(status.password && status.salt && status.kdf ? { salt: status.salt, kdf: status.kdf } : null);
        if (status.isNew) {
          setStep("password"); setBusy("");
        } else {
          setBusy("Sending a code...");
          await postJson("/api/auth/request", { email });
          setStep("code"); setBusy("");
        }
      } else if (step === "password") {
        if (password.length < MIN_PASSWORD_LENGTH) { submittingRef.current = false; setError(`Use at least ${MIN_PASSWORD_LENGTH} characters.`); return; }
        if (password !== repeat) { submittingRef.current = false; setError("The passwords don't match."); return; }
        setBusy("Creating your account...");
        await yieldToPaint();
        const keys = await newPassword(password);
        const created = await postJson<{ challenge: string; next: string }>("/api/auth/sign-up", { email, ...keys });
        setPassword(""); setRepeat("");
        // No recovery key yet: the server creates the keys only after the emailed code proves the inbox.
        setKek(keys.kek); setChallenge(created.challenge);
        setCode(""); setStep("code"); setBusy("");
      } else if (step === "code") {
        setBusy("Working...");
        if (isNew) {
          const verified = await postJson<{ challenge: string; next: string; secret: string; uri: string; recovery_key: string }>(
            "/api/auth/sign-up/verify", { challenge, code, kek });
          setChallenge(verified.challenge); setSecret({ secret: verified.secret, uri: verified.uri });
          setRecoveryKey(verified.recovery_key);
          setCode(""); setStep("recovery"); setBusy("");
        } else {
          const reply = await postJson<Done>("/api/auth/verify", { email, code });
          if (reply.next === "totp") { submittingRef.current = false; setChallenge(reply.challenge ?? ""); setCode(""); setStep("totp"); setBusy(""); return; }
          finish(reply); return;
        }
      } else if (step === "bridge") {
        if (!pwParams) { submittingRef.current = false; return; }
        setBusy("Checking your password...");
        await yieldToPaint();
        const keys = await derivePasswordKeys(bridgePassword, fromBase64Url(pwParams.salt), pwParams.kdf);
        setBridgePassword("");
        const reply = await postJson<Done>("/api/auth/password-login", { email, kek: toBase64Url(keys.kek) });
        if (reply.next === "totp") { submittingRef.current = false; setChallenge(reply.challenge ?? ""); setCode(""); setStep("totp"); setBusy(""); return; }
        finish(reply); return;
      } else if (step === "totp") {
        setBusy("Working...");
        const reply = await postJson<Done>("/api/auth/verify-totp", { challenge, code, remember_device: remember });
        finish(reply); return;
      }
    } catch (e) {
      const err = e as Error & { code?: string };
      // Never show the server's text verbatim: it can distinguish which factor
      // or branch failed. The one exception is the locally generated
      // connection message, which says nothing about the account.
      const generic = step === "code" || step === "totp"
        ? "That code didn't work. Check it and try again."
        : step === "bridge"
          ? "Email or password didn't work. Check both and try again."
        : step === "password"
          ? "Couldn't create your account. Check your password and try again."
          : step === "email"
            ? "Couldn't start sign-in. Check your email address and try again."
            : "Something went wrong. Try again.";
      // One server text is safe and needed verbatim: it tells a legacy account to use its
      // recovery key (or this password path) instead of guessing codes.
      const passthrough = err.message === "Couldn't reach Envi. Check your connection and try again."
        || err.message.includes("predates passwordless sign-in");
      setError(passthrough ? err.message : generic);
      if (err.code === "expired" || err.code === "account_not_found") reset();
    }
    submittingRef.current = false; setBusy("");
  }

  if (step === "bridge") return <form className="auth-form" onSubmit={submit}>
    <header className="auth-step-head"><h2 ref={headRef} tabIndex={-1}>Sign in with your password</h2><p>For accounts made before passwordless sign-in: your password opens your keys, then your authenticator code finishes sign-in.</p></header>
    <p className="auth-email">{email}</p>
    <p id={error ? "auth-error" : undefined} role={error ? "alert" : undefined} className="form-error auth-error-slot">{error}</p>
    <label>Password<input ref={focusOnMount} required type="password" autoComplete="current-password" value={bridgePassword} onChange={(e) => setBridgePassword(e.target.value)} aria-invalid={Boolean(error)} aria-describedby={error ? "auth-error" : undefined} /></label>
    <button className="button accent large" disabled={Boolean(busy)} aria-busy={Boolean(busy)}>{busy || "Sign in"}{busy ? <span className="spinner" /> : <ArrowRight />}</button>
    <button type="button" className="link-button" onClick={reset}>Start again</button>
  </form>;

  if (step === "recovery") return <div className="auth-form">
    <p role="status" className="sr-only">Step 3 of 4: Save your recovery key</p>
    <header className="auth-step-head"><h2 ref={headRef} tabIndex={-1}>Save your recovery key</h2><p>It resets your password if you forget it, and gets you in if you lose your phone.</p></header>
    {error && <p id="auth-error" role="alert" className="form-error">{error}</p>}
    <RecoveryKey value={recoveryKey} onDone={() => setStep("totp")} doneLabel="Continue" />
    <button type="button" className="link-button" onClick={reset}>Start again</button>
  </div>;

  if (step === "totp" && isNew && secret) return <div className="auth-form">
    <p role="status" className="sr-only">Step 4 of 4: Turn on two-step sign-in</p>
    <header className="auth-step-head"><h2 ref={headRef} tabIndex={-1}>Turn on two-step sign-in</h2><p>After the emailed code, Envi asks for a code from your phone. A stolen password and a stolen inbox are then still not enough.</p></header>
    <AuthenticatorSetup
      start={() => Promise.resolve(secret)}
      confirm={async (value) => {
        const reply = await postJson<Done>("/api/auth/sign-up/totp", { challenge, code: value, kek });
        setKek(""); setSecret(null); finish(reply);
      }}
      onDone={() => {}}
    />
    <button type="button" className="link-button" onClick={reset}>Start again</button>
  </div>;

  const label = STEP_LABELS[step];

  return <form className="auth-form" onSubmit={submit}>
    {step === "password" && <p role="status" className="sr-only">Step 1 of 4: Choose a password</p>}
    {step === "code" && isNew && <p role="status" className="sr-only">Step 2 of 4: Verify your email</p>}
    {step !== "email" && step !== "password" && <p className="auth-email">{email}</p>}
    {step === "email" && <label>Email address<input ref={focusOnMount} required type="email" inputMode="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" aria-invalid={Boolean(error)} aria-describedby={error ? "auth-error" : undefined} /></label>}
    {step === "password" && <>
      <label>Email address<input required type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={Boolean(error)} aria-describedby={error ? "auth-error" : undefined} /></label>
      <PasswordFields value={password} repeat={repeat} onChange={setPassword} onRepeat={setRepeat} />
    </>}
    {step === "code" && <label>Code from your email<input ref={focusOnMount} required type="text" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" aria-invalid={Boolean(error)} aria-describedby={error ? "auth-error" : undefined} /></label>}
    {step === "code" && <small>We sent a code to {email} to make sure it&apos;s you.</small>}
    {step === "totp" && <>
      <label>Code from your authenticator app<input ref={focusOnMount} required type="text" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456, or your recovery key" aria-invalid={Boolean(error)} aria-describedby={error ? "auth-error" : undefined} /></label>
      <label className="check"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember this browser for 30 days (if you allow it in Settings)</label>
      {!isNew && pwParams && <button type="button" className="link-button" onClick={() => { setError(""); setBridgePassword(""); setStep("bridge"); }}>Use your password instead</button>}
    </>}
    <p id={error ? "auth-error" : undefined} role={error ? "alert" : undefined} className="form-error auth-error-slot">{error}</p>
    <button className="button accent large" disabled={Boolean(busy)} aria-busy={Boolean(busy)}>{busy || label}{busy ? <span className="spinner" /> : <ArrowRight />}</button>
    {step === "email" && pwParams && <button type="button" className="link-button" onClick={() => { setError(""); setStep("bridge"); }}>Sign in with your password instead</button>}
    {step === "email" && <small>New here? Type your address: you&apos;ll choose a password and set up two-step sign-in. Forgot your password? <Link className="link-button" href="/recover">Reset it</Link>.</small>}
    {step !== "email" && <button type="button" className="link-button" onClick={reset}>Start again</button>}
  </form>;
}
