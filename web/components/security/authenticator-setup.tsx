"use client";
import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { renderSVG } from "uqr";
import { api } from "@/lib/api";
import CodeInput from "./code-input";

// AuthenticatorSetup: scan the QR code (or type the key), then enter a code from the app. Two-step sign-in
// turns on only once that code checks out.
export default function AuthenticatorSetup({ onDone }: { onDone: () => void }) {
  const started = useRef(false);
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [code, setCode] = useState(""); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    // Once only: a second start would replace the secret the person is scanning.
    if (started.current) return;
    started.current = true;
    api<{ secret: string; uri: string }>("/me/totp/start", { method: "POST" }).then(setSetup, (e) => setError((e as Error).message));
  }, []);

  async function confirm(value: string) {
    if (value.length !== 6 || busy) return;
    setBusy(true); setError("");
    try {
      await api("/me/totp/confirm", { method: "POST", body: JSON.stringify({ code: value }) });
      onDone();
    } catch (e) {
      setError((e as Error).message); setCode(""); setBusy(false);
    }
  }

  if (!setup) return error ? <p className="form-error">{error}</p> : <div className="authenticator-loading"><span className="spinner" /> Making your key...</div>;
  const key = setup.secret.match(/.{1,4}/g)!.join(" ");
  return <div className="authenticator">
    <div className="authenticator-scan">
      <div className="qr" dangerouslySetInnerHTML={{ __html: renderSVG(setup.uri, { border: 1 }) }} role="img" aria-label="QR code for your authenticator app" />
      <ol>
        <li><strong>Open an authenticator app</strong><span>Google Authenticator, 1Password, Authy, Aegis or any other.</span></li>
        <li><strong>Scan this code</strong><span>Or add an account by hand with the key below.</span></li>
        <li><strong>Enter the 6-digit code it shows</strong></li>
      </ol>
    </div>
    <div className="setup-key">
      <code>{key}</code>
      <button type="button" className="button ghost" onClick={() => { void navigator.clipboard.writeText(setup.secret); setCopied(true); }}>{copied ? <Check /> : <Copy />}{copied ? "Copied" : "Copy key"}</button>
    </div>
    <CodeInput value={code} onChange={setCode} onComplete={confirm} disabled={busy} />
    {error && <p className="form-error">{error}</p>}
    <button type="button" className="button primary large" disabled={busy || code.length !== 6} onClick={() => confirm(code)}>{busy ? "Checking..." : "Turn on two-step sign-in"}{busy && <span className="spinner" />}</button>
  </div>;
}
