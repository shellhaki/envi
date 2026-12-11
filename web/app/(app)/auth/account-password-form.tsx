"use client";
import { FormEvent, useState } from "react";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { derivePasswordKeys, fromBase64Url, postJson, toBase64Url, type Kdf } from "@/lib/password";
import AuthForm from "./auth-form";

type Step = "password" | "code" | "totp";

// Envi Cloud sign-in: email and password together. The password never leaves the browser: Argon2id turns
// it into an auth key (checked by the server) and a KEK (which unlocks this person's key for the new
// session). Then the emailed code, always, and the authenticator code once two-step sign-in is on.
export default function AccountPasswordForm({ next, initialEmail = "" }: { next?: string; initialEmail?: string }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>("password");
  const [email, setEmail] = useState(initialEmail); const [password, setPassword] = useState(""); const [code, setCode] = useState("");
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
    router.push(reply.two_factor === false ? "/secure-account" : next || "/dashboard");
    router.refresh();
  }

  async function sendNewLink() {
    setError(""); setNotice("");
    if (!email) { setError("Type your email address first."); return; }
    try {
      await postJson("/api/auth/password-setup/new-link", { email });
      setNotice(`If ${email} has an account without a password of its own, a link is on its way. It shows your password once.`);
    } catch (e) { setError((e as Error).message); }
  }

  async function submit(event: FormEvent) {
    event.preventDefault(); setError(""); setNotice("");
    try {
      if (step === "password") {
        setBusy("Checking password...");
        const settings = await postJson<{ salt: string; kdf: Kdf }>("/api/auth/prelogin", { email });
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
        if (reply.used_recovery_code) { router.push("/secure-account"); router.refresh(); return; }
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
    password: <>
      <label>Email address<input autoFocus={!initialEmail} required type="email" inputMode="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" /></label>
      <label>Password<input autoFocus={Boolean(initialEmail)} required type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
    </>,
    code: <label>Code from your email<input autoFocus required type="text" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" /></label>,
    totp: <label>Code from your authenticator app<input autoFocus required type="text" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456, or your recovery key" /></label>,
  };
  const label = { password: "Sign in", code: "Verify and continue", totp: "Verify and continue" }[step];

  return <form className="auth-form" onSubmit={submit}>
    {step !== "password" && <p className="auth-email">{email}</p>}
    {fields[step]}
    {step === "code" && <small>Your password was right. We sent a code to {email} to make sure it&apos;s you.</small>}
    {step === "totp" && <label className="check"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember this browser for 30 days (if you allow it in Settings)</label>}
    {error && <p className="form-error">{error}</p>}
    {notice && <p className="form-success">{notice}</p>}
    <button className="button accent large" disabled={Boolean(busy)}>{busy || label}{busy ? <span className="spinner" /> : <ArrowRight />}</button>
    {step === "password" && <small>No password yet? Use the link we emailed you, or <button type="button" className="link-button" onClick={sendNewLink}>email me one</button>. Forgot it? <Link className="link-button" href="/recover">Reset it</Link>. New here? <button type="button" className="link-button" onClick={() => setEmailCode(true)}>Sign up with an email code</button>.</small>}
    {step !== "password" && <button type="button" className="link-button" onClick={() => { setStep("password"); setPassword(""); setCode(""); setKek(""); setError(""); setNotice(""); }}>Start again</button>}
  </form>;
}
