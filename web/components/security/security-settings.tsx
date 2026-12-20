"use client";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Lock, MonitorSmartphone, Smartphone } from "@/components/icons";
import RecoveryKey from "@/components/recovery-key";
import Sheet from "@/components/sheet";
import { api } from "@/lib/api";
import { derivePasswordKeys, fromBase64Url, MIN_PASSWORD_LENGTH, newPassword, toBase64Url, type Kdf } from "@/lib/password";
import AuthenticatorSetup from "./authenticator-setup";
import CodeInput from "./code-input";
import PasswordFields from "./password-fields";

type Open = "" | "password" | "two-step" | "two-step-off" | "recovery";

// SecuritySettings: the Security card on Envi Cloud. Each row says where things stand; changes open in a
// side sheet. Changing the password only needs the current one; everything else needs the key the sign-up
// flow (or a recovery-key sign-in) puts in the session.
export default function SecuritySettings({ twoFactor, rememberDevices, keyInSession }: {
  twoFactor: boolean; rememberDevices: boolean; keyInSession: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState<Open>("");
  const close = () => { setOpen(""); router.refresh(); };

  return <>
    {!keyInSession && <p className="settings-note" id="key-session-note">You signed in with an emailed code, so changing your password is the one setting available here; it asks for the current one. The rest need a session holding your key.</p>}
    <div className="settings-rows">
      <Row icon={Lock} title="Password" text="Unlocks the keys that protect your secrets. It never leaves your device.">
        <button className="button secondary" onClick={() => setOpen("password")}>Change</button>
      </Row>
      <Row icon={Smartphone} title="Two-step sign-in" badge={twoFactor ? <span className="badge success">On</span> : <span className="badge">Off</span>}
        text={(twoFactor ? "A code from your authenticator app after the emailed code." : "Ask for a code from your phone too, so a stolen inbox isn't enough on its own.") + (!keyInSession ? " Needs a session holding your key." : "")}>
        {twoFactor
          ? <button className="button secondary" disabled={!keyInSession} aria-describedby={!keyInSession ? "key-session-note" : undefined} title={!keyInSession ? "Needs a session holding your key." : undefined} onClick={() => setOpen("two-step-off")}>Turn off</button>
          : <button className="button primary" disabled={!keyInSession} aria-describedby={!keyInSession ? "key-session-note" : undefined} title={!keyInSession ? "Needs a session holding your key." : undefined} onClick={() => setOpen("two-step")}>Set up</button>}
      </Row>
      {twoFactor && <Row icon={MonitorSmartphone} title="Remember devices" text="A browser or terminal that passed every step skips the authenticator code for 30 days. Turning this off forgets them all.">
        <Switch on={rememberDevices} label="Remember devices for 30 days" />
      </Row>}
      <Row icon={KeyRound} title="Recovery key" text="Resets a forgotten password and gets you past a lost phone. Lost it? Make a new one; the old one stops working.">
        <button className="button secondary" disabled={!keyInSession} aria-describedby={!keyInSession ? "key-session-note" : undefined} title={!keyInSession ? "Needs a session holding your key." : undefined} onClick={() => setOpen("recovery")}>Make a new one</button>
      </Row>
    </div>

    {open === "password" && <Sheet title="Change password" sub="Your recovery key keeps working." onClose={close}><ChangeAccountPassword onDone={close} /></Sheet>}
    {open === "two-step" && <Sheet title="Set up two-step sign-in" onClose={close}><AuthenticatorSetup onDone={close} /></Sheet>}
    {open === "two-step-off" && <Sheet title="Turn off two-step sign-in" sub="Enter a code from your authenticator app to confirm." onClose={close}><TurnOff onDone={close} /></Sheet>}
    {open === "recovery" && <Sheet title="New recovery key" onClose={close}><NewKey onDone={close} /></Sheet>}
  </>;
}

function Row({ icon: Icon, title, text, badge, children }: { icon: typeof Lock; title: string; text: string; badge?: React.ReactNode; children: React.ReactNode }) {
  return <div className="settings-row">
    <span className="settings-row-icon"><Icon /></span>
    <span className="settings-row-text"><strong>{title}{badge}</strong><small>{text}</small></span>
    <span className="settings-row-action">{children}</span>
  </div>;
}

function Switch({ on, label }: { on: boolean; label: string }) {
  const router = useRouter();
  const [value, setValue] = useState(on);
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  async function change(next: boolean) {
    if (busy) return;
    setBusy(true); setError(""); setValue(next);
    try { await api("/me/security", { method: "PUT", body: JSON.stringify({ remember_devices: next }) }); router.refresh(); }
    catch { setValue(!next); setError("Couldn't save — check your connection and try again."); }
    finally { setBusy(false); }
  }
  return <span className="switch-control">
    <button type="button" role="switch" aria-checked={value} aria-label={label} aria-describedby={error ? "remember-devices-error" : undefined} className="switch" disabled={busy} aria-busy={busy} onClick={() => change(!value)}><span /></button>
    {error && <p id="remember-devices-error" className="form-error" role="alert">{error}</p>}
  </span>;
}

function ChangeAccountPassword({ onDone }: { onDone: () => void }) {
  const [current, setCurrent] = useState(""); const [next, setNext] = useState(""); const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault(); setError("");
    if (next.length < MIN_PASSWORD_LENGTH) return setError(`Use at least ${MIN_PASSWORD_LENGTH} characters.`);
    if (next !== repeat) return setError("The new passwords don't match.");
    setBusy(true);
    try {
      const old = await api<{ salt: string; kdf: Kdf }>("/me/salt");
      const keys = await derivePasswordKeys(current, fromBase64Url(old.salt), old.kdf);
      await api("/me/password", { method: "POST", body: JSON.stringify({ ...(await newPassword(next)), current_auth_key: toBase64Url(keys.authKey), current_kek: toBase64Url(keys.kek) }) });
      onDone();
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }
  return <form className="sheet-form" onSubmit={submit}>
    <label>Current password<input autoFocus required type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} /></label>
    <PasswordFields value={next} repeat={repeat} onChange={setNext} onRepeat={setRepeat} autoFocus={false} />
    {error && <p className="form-error" role="alert">{error}</p>}
    <button className="button primary large" disabled={busy}>{busy ? "Saving..." : "Change password"}{busy && <span className="spinner" />}</button>
  </form>;
}

function TurnOff({ onDone }: { onDone: () => void }) {
  const [code, setCode] = useState(""); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  async function submit(value: string) {
    if (value.length !== 6 || busy) return;
    setBusy(true); setError("");
    try { await api("/me/totp/disable", { method: "POST", body: JSON.stringify({ code: value }) }); onDone(); }
    catch (e) { setError((e as Error).message); setCode(""); setBusy(false); }
  }
  return <div className="sheet-form">
    <CodeInput value={code} onChange={setCode} onComplete={submit} disabled={busy} errorId="code-error" invalid={!!error} />
    {error && <p className="form-error" role="alert" id="code-error">{error}</p>}
    <button type="button" className="button danger large" disabled={busy || code.length !== 6} onClick={() => submit(code)}>{busy ? "Turning off..." : "Turn off two-step sign-in"}</button>
  </div>;
}

function NewKey({ onDone }: { onDone: () => void }) {
  const [value, setValue] = useState(""); const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [confirming, setConfirming] = useState(false);
  if (value) return <RecoveryKey value={value} onDone={onDone} doneLabel="Done" />;
  async function make() {
    setBusy(true); setError("");
    try { setValue((await api<{ recovery_key: string }>("/me/recovery-key", { method: "POST" })).recovery_key); }
    catch (e) { setError((e as Error).message); setBusy(false); }
  }
  function requestMake() {
    if (busy) return;
    if (!confirming) { setConfirming(true); setError(""); return; }
    void make();
  }
  return <div className="sheet-form">
    <p className="settings-note">Your current recovery key stops working as soon as the new one is made. Make sure you can save the new one now.</p>
    {confirming && !error && <p className="form-error" role="alert">Replace your current key now? The old key stops working immediately.</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <button type="button" className={confirming ? "button danger large" : "button primary large"} disabled={busy} onClick={requestMake}>{busy ? "Making it..." : confirming ? "Replace current key — old key stops working" : "Make a new recovery key"}</button>
    {confirming && <button type="button" className="button secondary large" disabled={busy} onClick={() => setConfirming(false)}>Keep current key</button>}
  </div>;
}
