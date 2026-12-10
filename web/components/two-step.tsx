"use client";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { renderSVG } from "uqr";
import RecoveryKey from "@/components/recovery-key";
import { api } from "@/lib/api";

const APPS = "Google Authenticator, 1Password, Aegis, Authy, Microsoft Authenticator or any other authenticator app";

// TwoStep sets up, or turns off, the authenticator code asked for after the emailed code.
export default function TwoStep({ enabled, keyInSession }: { enabled: boolean; keyInSession: boolean }) {
  const router = useRouter();
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [code, setCode] = useState(""); const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");

  if (!keyInSession) return <p className="form-note">Sign out and sign in again with your password to change two-step sign-in.</p>;

  async function run(work: () => Promise<void>) {
    setBusy(true); setError("");
    try { await work(); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }
  const start = () => run(async () => setSetup(await api("/me/totp/start", { method: "POST" })));
  const confirm = (event: FormEvent) => { event.preventDefault(); void run(async () => {
    const reply = await api<{ recovery_codes: string[] }>("/me/totp/confirm", { method: "POST", body: JSON.stringify({ code }) });
    setCode(""); setSetup(null); setCodes(reply.recovery_codes);
  }); };
  const disable = (event: FormEvent) => { event.preventDefault(); void run(async () => {
    await api("/me/totp/disable", { method: "POST", body: JSON.stringify({ code }) });
    setCode(""); router.refresh();
  }); };

  if (codes) return <RecoveryKey
    value={codes.join("\n")}
    intro={<p><strong>Two-step sign-in is on.</strong> Each recovery code signs you in once if you lose your phone, and turns two-step sign-in off so you can set it up again. They&apos;re shown only now.</p>}
    confirmText="I saved these recovery codes"
    onDone={() => { setCodes(null); router.refresh(); }}
    doneLabel="Done"
  />;
  if (setup) return <form className="totp-setup" onSubmit={confirm}>
    <p>Scan this with {APPS}. Envi Authenticator for Chrome, Brave and Edge will be on this list too.</p>
    <div dangerouslySetInnerHTML={{ __html: renderSVG(setup.uri, { border: 1 }) }} />
    <small>Can&apos;t scan? Type this key: <code>{setup.secret}</code></small>
    <label>Code from the app<input autoFocus required inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" /></label>
    {error && <p className="form-error">{error}</p>}
    <button className="button primary" disabled={busy}>{busy ? "Checking..." : "Turn on"}</button>
  </form>;
  if (enabled) return <form className="password-form" onSubmit={disable}>
    <label>Code from your authenticator, to turn it off<input required inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} /></label>
    {error && <p className="form-error">{error}</p>}
    <button className="button secondary" disabled={busy}>Turn off two-step sign-in</button>
  </form>;
  return <>{error && <p className="form-error">{error}</p>}<button className="button primary" onClick={start} disabled={busy}>Set up two-step sign-in</button></>;
}
