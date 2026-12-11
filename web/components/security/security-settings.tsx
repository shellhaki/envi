"use client";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Lock, MonitorSmartphone, Smartphone } from "lucide-react";
import RecoveryKey from "@/components/recovery-key";
import Sheet from "@/components/sheet";
import { api } from "@/lib/api";
import { derivePasswordKeys, fromBase64Url, MIN_PASSWORD_LENGTH, newPassword, postJson, toBase64Url, type Kdf } from "@/lib/password";
import AuthenticatorSetup from "./authenticator-setup";
import CodeInput from "./code-input";
import PasswordFields from "./password-fields";

type Open = "" | "password" | "two-step" | "two-step-off" | "recovery";

// SecuritySettings: the Security card on Envi Cloud. Each row says where things stand; changes open in a
// side sheet. Changing anything needs the key a password sign-in puts in the session.
export default function SecuritySettings({ email, twoFactor, rememberDevices, keyInSession }: {
  email: string; twoFactor: boolean; rememberDevices: boolean; keyInSession: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState<Open>("");
  const close = () => { setOpen(""); router.refresh(); };

  return <>
    {!keyInSession && <p className="settings-note">You signed in without your password, so these settings are locked. Sign out and sign in with your password to change them.</p>}
    <div className="settings-rows">
      <Row icon={Lock} title="Password" text="Unlocks the keys that protect your secrets. It never leaves your device.">
        <button className="button secondary" disabled={!keyInSession} onClick={() => setOpen("password")}>Change</button>
      </Row>
      <Row icon={Smartphone} title="Two-step sign-in" badge={twoFactor ? <span className="badge success">On</span> : <span className="badge">Off</span>}
        text={twoFactor ? "A code from your authenticator app after your password and the emailed code." : "Ask for a code from your phone too, so a stolen password and inbox aren't enough."}>
        {twoFactor
          ? <button className="button secondary" disabled={!keyInSession} onClick={() => setOpen("two-step-off")}>Turn off</button>
          : <button className="button primary" disabled={!keyInSession} onClick={() => setOpen("two-step")}>Set up</button>}
      </Row>
      {twoFactor && <Row icon={MonitorSmartphone} title="Remember devices" text="A browser or terminal that passed every step skips the authenticator code for 30 days. Turning this off forgets them all.">
        <Switch on={rememberDevices} label="Remember devices for 30 days" />
      </Row>}
      <Row icon={KeyRound} title="Recovery key" text="Resets a forgotten password and gets you past a lost phone. Lost it? Make a new one; the old one stops working.">
        <button className="button secondary" disabled={!keyInSession} onClick={() => setOpen("recovery")}>Make a new one</button>
      </Row>
    </div>

    {open === "password" && <Sheet title="Change password" sub="Your recovery key keeps working." onClose={close}><ChangeAccountPassword email={email} onDone={close} /></Sheet>}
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
  async function change(next: boolean) {
    setValue(next);
    try { await api("/me/security", { method: "PUT", body: JSON.stringify({ remember_devices: next }) }); router.refresh(); }
    catch { setValue(!next); }
  }
  return <button type="button" role="switch" aria-checked={value} aria-label={label} className="switch" onClick={() => change(!value)}><span /></button>;
}

function ChangeAccountPassword({ email, onDone }: { email: string; onDone: () => void }) {
  const [current, setCurrent] = useState(""); const [next, setNext] = useState(""); const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault(); setError("");
    if (next.length < MIN_PASSWORD_LENGTH) return setError(`Use at least ${MIN_PASSWORD_LENGTH} characters.`);
    if (next !== repeat) return setError("The new passwords don't match.");
    setBusy(true);
    try {
      const old = await postJson<{ salt: string; kdf: Kdf }>("/api/auth/prelogin", { email });
      const keys = await derivePasswordKeys(current, fromBase64Url(old.salt), old.kdf);
      await api("/me/password", { method: "POST", body: JSON.stringify({ ...(await newPassword(next)), current_auth_key: toBase64Url(keys.authKey), current_kek: toBase64Url(keys.kek) }) });
      onDone();
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }
  return <form className="sheet-form" onSubmit={submit}>
    <label>Current password<input autoFocus required type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} /></label>
    <PasswordFields value={next} repeat={repeat} onChange={setNext} onRepeat={setRepeat} autoFocus={false} />
    {error && <p className="form-error">{error}</p>}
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
    <CodeInput value={code} onChange={setCode} onComplete={submit} disabled={busy} />
    {error && <p className="form-error">{error}</p>}
    <button type="button" className="button danger large" disabled={busy || code.length !== 6} onClick={() => submit(code)}>{busy ? "Turning off..." : "Turn off two-step sign-in"}</button>
  </div>;
}

function NewKey({ onDone }: { onDone: () => void }) {
  const [value, setValue] = useState(""); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  if (value) return <RecoveryKey value={value} onDone={onDone} doneLabel="Done" />;
  async function make() {
    setBusy(true); setError("");
    try { setValue((await api<{ recovery_key: string }>("/me/recovery-key", { method: "POST" })).recovery_key); }
    catch (e) { setError((e as Error).message); setBusy(false); }
  }
  return <div className="sheet-form">
    <p className="settings-note">Your current recovery key stops working as soon as the new one is made. Make sure you can save the new one now.</p>
    {error && <p className="form-error">{error}</p>}
    <button type="button" className="button primary large" disabled={busy} onClick={make}>{busy ? "Making it..." : "Make a new recovery key"}</button>
  </div>;
}
