"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Copy, Eye, EyeOff, KeyRound } from "lucide-react";

export type SharedLogin = { id: string; label: string; username: string };
type Purpose = "reveal" | "copy";
type Challenge = { challenge: string; purpose: Purpose };

async function send<T>(resource: string, body: object): Promise<T> {
  const response = await fetch(resource, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Could not verify your access.");
  return data as T;
}

function SharedLoginRow({ login, resource }: { login: SharedLogin; resource: string }) {
  const [challenge, setChallenge] = useState<Challenge>();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const codeInput = useRef<HTMLInputElement>(null);
  const locked = useRef(false);

  useEffect(() => { if (challenge) codeInput.current?.focus(); }, [challenge]);
  useEffect(() => {
    const hide = () => { if (document.hidden) setPassword(""); };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, []);

  async function request(purpose: Purpose) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setPassword("");
    setChallenge(undefined);
    setError("");
    setNotice("");
    try {
      const data = await send<{ challenge: string }>(resource, { action: "login-code", login: login.id, purpose });
      setChallenge({ challenge: data.challenge, purpose });
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not send a verification code.");
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!challenge || locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    const { purpose } = challenge;
    const code = new FormData(event.currentTarget).get("code");
    const result = send<{ password: string }>(resource, {
      action: "login-confirm", login: login.id, purpose, challenge: challenge.challenge, code,
    });
    let clipboard: Promise<boolean> | null = null;
    // Safari requires the write to begin during the user gesture. The
    // clipboard item only resolves after the server accepts the code.
    if (purpose === "copy" && navigator.clipboard && typeof ClipboardItem !== "undefined") {
      try {
        clipboard = navigator.clipboard.write([new ClipboardItem({
          "text/plain": result.then(data => new Blob([data.password], { type: "text/plain" })),
        })]).then(() => true, () => false);
      } catch {
        // Older browsers can still try writeText after verification.
      }
    }
    try {
      const data = await result;
      setChallenge(undefined);
      if (purpose === "reveal") {
        if (!document.hidden) setPassword(data.password);
      } else {
        if (!await clipboard) await navigator.clipboard.writeText(data.password);
        setNotice("Sample password copied.");
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not complete that action. Try again.");
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  return <li className="vault-shared-row">
    <div className="handoff-login"><KeyRound aria-hidden="true" /><div><strong>{login.label}</strong><span>{login.username}</span></div></div>
    <span className="handoff-password-label">Sample password</span>
    <div className="handoff-input vault-shared-value" aria-label={password ? undefined : "Password hidden"}>{password || "••••••••••••"}</div>
    {!challenge ? <div className="handoff-actions">
      <button className="button secondary" type="button" disabled={busy}
        onClick={() => password ? setPassword("") : void request("reveal")}>
        {password ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}{password ? "Hide" : "Reveal"}
      </button>
      <button className="button secondary" type="button" disabled={busy} onClick={() => void request("copy")}><Copy aria-hidden="true" />Copy</button>
    </div> : <form className="vault-shared-confirm" onSubmit={confirm}>
      <p>Enter the fresh code sent to your invited email to {challenge.purpose} this sample password.</p>
      <label htmlFor={`vault-code-${login.id}`}>Verification code</label>
      <input ref={codeInput} className="handoff-input" id={`vault-code-${login.id}`} name="code"
        inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required />
      <div className="handoff-actions">
        <button className="button accent" type="submit" disabled={busy}>{busy ? "Checking…" : challenge.purpose === "copy" ? "Verify and copy" : "Verify and reveal"}</button>
        <button className="button secondary" type="button" disabled={busy} onClick={() => { setChallenge(undefined); setError(""); }}>Cancel</button>
      </div>
    </form>}
    {error && <p className="handoff-error" role="alert">{error}</p>}
    <div className="handoff-copy-status" role="status">{notice}</div>
  </li>;
}

export default function SharedLogins({ logins, resource }: { logins: SharedLogin[]; resource: string }) {
  if (!logins.length) return null;
  return <section className="handoff-card" aria-labelledby="client-logins">
    <div className="handoff-card-head"><h2 id="client-logins">Shared logins</h2><span className="handoff-badge">Sample data</span></div>
    <ul className="vault-shared-list">{logins.map(login => <SharedLoginRow key={login.id} login={login} resource={resource} />)}</ul>
  </section>;
}
