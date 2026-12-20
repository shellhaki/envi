"use client";
import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "@/components/icons";
import { renderSVG } from "uqr";
import { api } from "@/lib/api";
import CodeInput from "./code-input";

// postJson's local connection message: safe to show, says nothing about the account or code.
const CONNECTION_ERROR = "Couldn't reach Envi. Check your connection and try again.";

// AuthenticatorSetup: scan the QR code (or type the key), then enter a code from the app. Two-step sign-in
// turns on only once that code checks out. start and confirm default to the Settings endpoints; sign-up
// passes its own, since its secret comes from the sign-up challenge and there is no session yet.
export default function AuthenticatorSetup({ onDone, start, confirm }: {
  onDone: () => void;
  start?: () => Promise<{ secret: string; uri: string }>;
  confirm?: (code: string) => Promise<void>;
}) {
  const started = useRef(false);
  const submittingRef = useRef(false);
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [code, setCode] = useState(""); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const [copied, setCopied] = useState(false); const [copyFailed, setCopyFailed] = useState(false);

  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (copyTimer.current) clearTimeout(copyTimer.current); }, []);

  async function load() {
    try { setSetup(await (start ? start() : api<{ secret: string; uri: string }>("/me/totp/start", { method: "POST" }))); }
    catch (e) { setError((e as Error).message === CONNECTION_ERROR ? CONNECTION_ERROR : "Couldn't make your key. Try again."); }
  }

  useEffect(() => {
    // Once only: a second start would replace the secret the person is scanning.
    if (started.current) return;
    started.current = true;
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function retry() {
    started.current = false;
    setError("");
    started.current = true;
    void load();
  }

  async function copyKey() {
    if (!setup) return;
    try {
      await navigator.clipboard.writeText(setup.secret);
      setCopyFailed(false);
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
      setCopyFailed(true);
    }
  }

  async function confirmCode(value: string) {
    if (value.length !== 6 || busy || submittingRef.current) return;
    submittingRef.current = true;
    setBusy(true); setError("");
    try {
      if (confirm) await confirm(value);
      else await api("/me/totp/confirm", { method: "POST", body: JSON.stringify({ code: value }) });
      onDone();
    } catch (e) {
      submittingRef.current = false;
      setError((e as Error).message === CONNECTION_ERROR ? CONNECTION_ERROR : "That code didn't work. Check it and try again."); setCode(""); setBusy(false);
    }
  }

  if (!setup) return error ? <div className="authenticator"><p className="form-error" role="alert">{error}</p><button type="button" className="button secondary" onClick={retry}>Try again</button></div> : <div className="authenticator-loading" role="status" aria-live="polite"><span className="spinner" aria-hidden="true" /> Making your key...</div>;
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
      <button type="button" className="button ghost" onClick={copyKey}>{copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}<span aria-live="polite">{copied ? "Copied" : copyFailed ? "Copy failed" : "Copy key"}</span></button>
    </div>
    {copyFailed && <p className="form-error" role="alert">Select the key above and press Cmd/Ctrl+C.</p>}
    <CodeInput value={code} onChange={setCode} onComplete={confirmCode} disabled={busy} errorId="code-error" invalid={!!error} />
    {error && <p className="form-error" role="alert" id="code-error">{error}</p>}
    <button type="button" className="button primary large" disabled={busy || code.length !== 6} onClick={() => confirmCode(code)}>{busy ? "Checking..." : "Turn on two-step sign-in"}{busy && <span className="spinner" />}</button>
  </div>;
}
