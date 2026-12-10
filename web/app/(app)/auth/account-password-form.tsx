"use client";
import { FormEvent, useState } from "react";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { derivePasswordKeys, fromBase64Url, postJson, toBase64Url, type Kdf } from "@/lib/password";
import AuthForm from "./auth-form";

type Step = "email" | "password" | "code" | "totp";

// Envi Cloud sign-in with a password: the password never leaves the browser. Argon2id turns it into an
// auth key (checked by the server) and a KEK (which unlocks this person's key for the new session). Then
// the emailed code, always, and the authenticator code once two-step sign-in is on.
export default function AccountPasswordForm({ next }: { next?: string }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [code, setCode] = useState("");
  const [settings, setSettings] = useState<{ salt: string; kdf: Kdf } | null>(null);
  const [challenge, setChallenge] = useState(""); const [kek, setKek] = useState("");
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(""); const [error, setError] = useState(""); const [notice, setNotice] = useState("");
  const [emailCode, setEmailCode] = useState(false);

  if (emailCode) return <>
    <AuthForm next={next} />
    <button type="button" className="link-button" onClick={() => setEmailCode(false)}>Sign in with a password</button>
  </>;

  function finish(reply: { two_factor?: boolean }) {
    // Stays busy through the navigation: codes are single-use, so a second submit would fail.
    router.push(reply.two_factor === false && !next ? "/settings#two-step" : next || "/dashboard");
    router.refresh();
  }

  async function sendNewLink() {
    setError(""); setNotice("");
    try {
      await postJson("/api/auth/password-setup/new-link", { email });
      setNotice(`If ${email} is still waiting to set a password, a new link is on its way.`);
    } catch (e) { setError((e as Error).message); }
  }

  async function submit(event: FormEvent) {
    event.preventDefault(); setError(""); setNotice("");
    try {
      if (step === "email") {
        setBusy("Working...");
        setSettings(await postJson("/api/auth/prelogin", { email }));
        setStep("password");
      } else if (step === "password" && settings) {
        setBusy("Checking password...");
        const keys = await derivePasswordKeys(password, fromBase64Url(settings.salt), settings.kdf);
        const started = await postJson<{ challenge: string }>("/api/auth/sign-in", { email, auth_key: toBase64Url(keys.authKey) });
        setPassword(""); setKek(toBase64Url(keys.kek)); setChallenge(started.challenge); setStep("code");
      } else if (step === "code") {
        setBusy("Working...");
        const reply = await postJson<{ next?: string; two_factor?: boolean }>("/api/auth/sign-in/verify", { challenge, code, kek });
        if (reply.next === "totp") { setCode(""); setStep("totp"); setBusy(""); return; }
        return finish(reply);
      } else {
        setBusy("Working...");
        const reply = await postJson<{ two_factor?: boolean; used_recovery_code?: boolean }>("/api/auth/sign-in/totp", { challenge, code, kek, remember_device: remember });
        if (reply.used_recovery_code) { router.push("/settings#two-step"); router.refresh(); return; }
        return finish(reply);
      }
    } catch (e) {
      const err = e as Error & { code?: string };
      setError(err.message);
      if (err.code === "expired") { setStep("password"); setCode(""); setKek(""); }
    }
    setBusy("");
  }

  const fields: Record<Step, React.JSX.Element> = {
    email: <label>Email address<input autoFocus required type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" /></label>,
    password: <label>Password<input autoFocus required type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>,
    code: <label>Code from your email<input autoFocus required type="text" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" /></label>,
    totp: <label>Code from your authenticator app<input autoFocus required type="text" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456, or a recovery code" /></label>,
  };
  const label = { email: "Continue", password: "Sign in", code: "Verify and continue", totp: "Verify and continue" }[step];

  return <form className="auth-form" onSubmit={submit}>
    {step !== "email" && <p className="auth-email">{email}</p>}
    {fields[step]}
    {step === "code" && <small>Your password was right. We sent a code to {email} to make sure it&apos;s you.</small>}
    {step === "totp" && <label className="check"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember this browser for 30 days (if you allow it in Settings)</label>}
    {error && <p className="form-error">{error}</p>}
    {notice && <p className="form-success">{notice}</p>}
    <button className="button accent large" disabled={Boolean(busy)}>{busy || label}{busy ? <span className="spinner" /> : <ArrowRight />}</button>
    {step === "password" && <small>Haven&apos;t set a password yet? Check your email for the link to set one, or <button type="button" className="link-button" onClick={sendNewLink}>send a new link</button>. Forgot it? <Link className="link-button" href="/recover">Reset it</Link>. New here? <button type="button" className="link-button" onClick={() => setEmailCode(true)}>Sign up with an email code</button>.</small>}
    {step !== "email" && <button type="button" className="link-button" onClick={() => { setStep("email"); setPassword(""); setCode(""); setKek(""); setError(""); setNotice(""); }}>Use another email</button>}
  </form>;
}
