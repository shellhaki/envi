"use client";
import { FormEvent, useEffect, useRef, useState } from "react";
import { afterSetup } from "@/lib/coupon";
import { useRouter } from "next/navigation";
import { Check, KeyRound, Lock, Smartphone } from "lucide-react";
import RecoveryKey from "@/components/recovery-key";
import AuthenticatorSetup from "@/components/security/authenticator-setup";
import PasswordFields from "@/components/security/password-fields";
import { api } from "@/lib/api";
import { derivePasswordKeys, fromBase64Url, MIN_PASSWORD_LENGTH, newPassword, toBase64Url, type Kdf } from "@/lib/password";

type Step = "password" | "authenticator" | "recovery" | "done";

const STEPS: Record<Exclude<Step, "done">, { label: string; icon: typeof Lock }> = {
  password: { label: "Password", icon: Lock },
  authenticator: { label: "Authenticator", icon: Smartphone },
  recovery: { label: "Recovery key", icon: KeyRound },
};

// SecureFlow walks someone through what their account still needs: their own password (which also gives
// them a recovery key), then two-step sign-in, then the recovery key, shown once at the end.
// Someone still on a temporary password proves it as the current one, since their session holds no key.
export default function SecureFlow({ needsPassword, needsTwoFactor, needsRecoveryKey, needsCurrent }: { needsPassword: boolean; needsTwoFactor: boolean; needsRecoveryKey: boolean; needsCurrent: boolean }) {
  const router = useRouter();
  const steps: Exclude<Step, "done">[] = [
    ...(needsPassword ? ["password" as const] : []),
    ...(needsTwoFactor ? ["authenticator" as const] : []),
    ...(needsPassword || needsRecoveryKey ? ["recovery" as const] : []),
  ];
  const [step, setStep] = useState<Step>(steps[0] ?? "done");
  const [password, setPassword] = useState(""); const [repeat, setRepeat] = useState("");
  const [temporary, setTemporary] = useState("");
  const [recoveryKey, setRecoveryKey] = useState("");
  const [busy, setBusy] = useState(""); const [error, setError] = useState("");
  const [savedWithoutKey, setSavedWithoutKey] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const previousStepRef = useRef(step);
  useEffect(() => {
    if (previousStepRef.current === step) return;
    previousStepRef.current = step;
    headingRef.current?.focus();
  }, [step]);

  const after = (current: Step): Step => steps[steps.indexOf(current as Exclude<Step, "done">) + 1] ?? "done";

  async function savePassword(event: FormEvent) {
    event.preventDefault();
    if (savedWithoutKey) return;
    setError("");
    if (password.length < MIN_PASSWORD_LENGTH) return setError(`Use at least ${MIN_PASSWORD_LENGTH} characters.`);
    if (password !== repeat) return setError("The passwords don't match.");
    try {
      setBusy("Protecting your keys...");
      let current = { current_auth_key: "", current_kek: "" };
      if (needsCurrent) {
        if (!temporary) { setError("Type the temporary password from your email first."); setBusy(""); return; }
        const old = await api<{ salt: string; kdf: Kdf }>("/me/salt");
        const keys = await derivePasswordKeys(temporary, fromBase64Url(old.salt), old.kdf);
        current = { current_auth_key: toBase64Url(keys.authKey), current_kek: toBase64Url(keys.kek) };
      }
      const reply = await api<{ recovery_key?: string }>("/me/password", { method: "POST", body: JSON.stringify({ ...(await newPassword(password)), ...current }) });
      if (!reply.recovery_key) {
        setSavedWithoutKey(true);
        setPassword(""); setRepeat(""); setTemporary("");
        setError("Your password was saved, but Envi did not return a recovery key. Do not continue — contact support.");
        setBusy("");
        return;
      }
      setPassword(""); setRepeat(""); setTemporary(""); setRecoveryKey(reply.recovery_key);
      setStep(after("password"));
    } catch (e) { setError((e as Error).message); }
    setBusy("");
  }

  async function makeRecoveryKey() {
    setBusy("Making it..."); setError("");
    try { setRecoveryKey((await api<{ recovery_key: string }>("/me/recovery-key", { method: "POST" })).recovery_key); }
    catch (e) { setError((e as Error).message); }
    setBusy("");
  }

  const index = step === "done" ? steps.length : steps.indexOf(step);
  return <div className="secure-flow">
    {steps.length > 1 && <ol className="stepper" aria-label="Steps">
      {steps.map((s, i) => {
        const { label, icon: Icon } = STEPS[s];
        const state = i < index ? "done" : i === index ? "current" : "next";
        return <li key={s} className={state} aria-current={state === "current" ? "step" : undefined}>
          <span className="stepper-mark" aria-hidden="true">{state === "done" ? <Check /> : <Icon />}</span>
          <span className="stepper-label"><small>Step {i + 1}</small>{label}<span className="sr-only">{state === "done" ? " (completed)" : state === "current" ? " (current step)" : " (not started)"}</span></span>
        </li>;
      })}
    </ol>}

    <section className="secure-card" key={step}>
      {step === "password" && <form onSubmit={savePassword} className="auth-form">
        <header><h1 ref={headingRef} tabIndex={-1}>Choose your password</h1><p>It unlocks the keys that protect your secrets. It never leaves this device, so Envi can&apos;t see it or reset it.</p></header>
        {needsCurrent && <label>Temporary password from your email<input autoFocus required type="password" autoComplete="current-password" aria-invalid={Boolean(error)} aria-describedby={error ? "secure-form-error" : undefined} value={temporary} onChange={(e) => setTemporary(e.target.value)} /></label>}
        <PasswordFields value={password} repeat={repeat} onChange={setPassword} onRepeat={setRepeat} autoFocus={!needsCurrent} />
        {error && <p className="form-error" role="alert" id="secure-form-error">{error}</p>}
        {savedWithoutKey
          ? <p className="form-error">Contact support — your password has been saved, so don&apos;t try again here.</p>
          : <button className="button accent large" disabled={Boolean(busy) || savedWithoutKey}>{busy || "Continue"}{busy && <span className="spinner" />}</button>}
      </form>}

      {step === "authenticator" && <>
        <header><h1 ref={headingRef} tabIndex={-1}>Turn on two-step sign-in</h1><p>After your password and the emailed code, Envi asks for a code from your phone. A stolen password and a stolen inbox are then still not enough.</p></header>
        <AuthenticatorSetup onDone={() => setStep(after("authenticator"))} />
      </>}

      {step === "recovery" && <>
        <header><h1 ref={headingRef} tabIndex={-1}>Save your recovery key</h1></header>
        {recoveryKey ? <RecoveryKey value={recoveryKey} onDone={() => setStep("done")} doneLabel="Finish" /> : <>
          <p>If you forget your password, only this key opens your secrets again. Envi shows it once and can&apos;t reset it for you.</p>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button type="button" className="button accent large" disabled={Boolean(busy)} onClick={() => void makeRecoveryKey()}>{busy || "Show my recovery key"}</button>
        </>}
      </>}

      {step === "done" && <div className="secure-done">
        <span className="done-mark"><Check /></span>
        <h1 ref={headingRef} tabIndex={-1}>Your account is secure</h1>
        <p>Next time, sign in with your {needsPassword ? "email" : "email, password"}{needsTwoFactor ? ", the emailed code and a code from your authenticator app" : " and the emailed code"}.</p>
        <button className="button accent large" onClick={() => { router.push(afterSetup()); router.refresh(); }}>Go to your dashboard</button>
      </div>}
    </section>
  </div>;
}
