"use client";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, KeyRound, Lock, Smartphone } from "lucide-react";
import RecoveryKey from "@/components/recovery-key";
import AuthenticatorSetup from "@/components/security/authenticator-setup";
import PasswordFields from "@/components/security/password-fields";
import { api } from "@/lib/api";
import { MIN_PASSWORD_LENGTH, newPassword } from "@/lib/password";

type Step = "password" | "authenticator" | "recovery" | "done";

const STEPS: Record<Exclude<Step, "done">, { label: string; icon: typeof Lock }> = {
  password: { label: "Password", icon: Lock },
  authenticator: { label: "Authenticator", icon: Smartphone },
  recovery: { label: "Recovery key", icon: KeyRound },
};

// SecureFlow walks someone through what their account still needs: their own password (which also gives
// them a recovery key), then two-step sign-in, then the recovery key, shown once at the end.
export default function SecureFlow({ needsPassword, needsTwoFactor }: { needsPassword: boolean; needsTwoFactor: boolean }) {
  const router = useRouter();
  const steps: Exclude<Step, "done">[] = [
    ...(needsPassword ? ["password" as const] : []),
    ...(needsTwoFactor ? ["authenticator" as const] : []),
    ...(needsPassword ? ["recovery" as const] : []),
  ];
  const [step, setStep] = useState<Step>(steps[0] ?? "done");
  const [password, setPassword] = useState(""); const [repeat, setRepeat] = useState("");
  const [recoveryKey, setRecoveryKey] = useState("");
  const [busy, setBusy] = useState(""); const [error, setError] = useState("");

  const after = (current: Step): Step => steps[steps.indexOf(current as Exclude<Step, "done">) + 1] ?? "done";

  async function savePassword(event: FormEvent) {
    event.preventDefault(); setError("");
    if (password.length < MIN_PASSWORD_LENGTH) return setError(`Use at least ${MIN_PASSWORD_LENGTH} characters.`);
    if (password !== repeat) return setError("The passwords don't match.");
    try {
      setBusy("Protecting your keys...");
      const reply = await api<{ recovery_key?: string }>("/me/password", { method: "POST", body: JSON.stringify({ ...(await newPassword(password)), current_auth_key: "", current_kek: "" }) });
      setPassword(""); setRepeat(""); setRecoveryKey(reply.recovery_key ?? "");
      setStep(after("password"));
    } catch (e) { setError((e as Error).message); }
    setBusy("");
  }

  const index = step === "done" ? steps.length : steps.indexOf(step);
  return <div className="secure-flow">
    {steps.length > 1 && <ol className="stepper" aria-label="Steps">
      {steps.map((s, i) => {
        const { label, icon: Icon } = STEPS[s];
        const state = i < index ? "done" : i === index ? "current" : "next";
        return <li key={s} className={state} aria-current={state === "current" ? "step" : undefined}>
          <span className="stepper-mark">{state === "done" ? <Check /> : <Icon />}</span>
          <span className="stepper-label"><small>Step {i + 1}</small>{label}</span>
        </li>;
      })}
    </ol>}

    <section className="secure-card" key={step}>
      {step === "password" && <form onSubmit={savePassword} className="auth-form">
        <header><h1>Choose your password</h1><p>It unlocks the keys that protect your secrets. It never leaves this device, so Envi can&apos;t see it or reset it.</p></header>
        <PasswordFields value={password} repeat={repeat} onChange={setPassword} onRepeat={setRepeat} />
        {error && <p className="form-error">{error}</p>}
        <button className="button accent large" disabled={Boolean(busy)}>{busy || "Continue"}{busy && <span className="spinner" />}</button>
      </form>}

      {step === "authenticator" && <>
        <header><h1>Turn on two-step sign-in</h1><p>After your password and the emailed code, Envi asks for a code from your phone. A stolen password and a stolen inbox are then still not enough.</p></header>
        <AuthenticatorSetup onDone={() => setStep(after("authenticator"))} />
      </>}

      {step === "recovery" && <>
        <header><h1>Save your recovery key</h1></header>
        <RecoveryKey value={recoveryKey} onDone={() => setStep("done")} doneLabel="Finish" />
      </>}

      {step === "done" && <div className="secure-done">
        <span className="done-mark"><Check /></span>
        <h1>Your account is secure</h1>
        <p>Next time, sign in with your email, your password, the emailed code{needsTwoFactor ? " and a code from your authenticator app" : ""}.</p>
        <button className="button accent large" onClick={() => { router.push("/dashboard"); router.refresh(); }}>Go to your dashboard</button>
      </div>}
    </section>
  </div>;
}
