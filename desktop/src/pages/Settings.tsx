// Account, appearance, CLI sign-in approval, API keys, password and sign-out.
import { getVersion } from "@tauri-apps/api/app";
import { KeyRound, LogOut, Monitor, Moon, Plus, Sun, Terminal, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useApp, useIntent } from "../app";
import { ApiKey, envi, errorText } from "../lib/envi";
import { EXPIRY, PERMISSIONS, shortDate } from "../lib/format";
import { Theme, useChanged, useTheme } from "../shared";
import { Field, Kbd, Loading, Once, PageHead, Segmented, Select, Sheet, SheetButtons } from "../ui";

export function SettingsPage() {
  const app = useApp();
  const [theme, setTheme] = useTheme();
  const [version, setVersion] = useState("");
  useEffect(() => { getVersion().then(setVersion).catch(() => {}); }, []);

  return (
    <div className="page">
      <PageHead title="Settings" sub="For your account and this Mac." />
      <div className="content settings">
        <Section title="Account" text={app.selfHosted ? `You sign in to this self-hosted Envi with a password${app.isAdmin ? ", as its admin" : ""}.` : "You sign in with a code sent to your email."}>
          <Row label="Email"><code>{app.me.Email}</code></Row>
          <Row label="Server"><code>{app.apiUrl}</code></Row>
          <Row label="Sign out" text="Signs out this app and the envi CLI on this Mac.">
            <button className="button secondary" onClick={async () => { try { await envi.signOut(); } catch (e) { app.fail(e); } }}><LogOut />Sign out</button>
          </Row>
        </Section>

        <Section title="Appearance">
          <Row label="Theme">
            <Segmented<Theme> label="Theme" value={theme} onChange={setTheme} options={[
              { value: "system", label: <><Monitor />System</> }, { value: "light", label: <><Sun />Light</> }, { value: "dark", label: <><Moon />Dark</> },
            ]} />
          </Row>
        </Section>

        <ApproveCli />
        <ApiKeys />
        {app.selfHosted && <Password />}

        <Section title="Keyboard">
          <div className="shortcuts">
            {[["⌘K", "Command menu"], ["⌥⌘E", "Menu bar panel, from any app"], ["⌘N", "Add secrets"], ["⌘O", "Import a .env file"], ["⇧⌘C", "Copy environment as .env"], ["⌘F", "Filter secrets"], ["⌘1 to ⌘6", "Switch page"], ["↵ / space / ⌫", "Edit, reveal, delete the selected secret"]].map(([k, t]) => (
              <div key={k} className="shortcut"><Kbd>{k}</Kbd><span>{t}</span></div>
            ))}
          </div>
        </Section>

        <Section title="About">
          <Row label="Envi for Mac"><span className="muted">Version {version}</span></Row>
          <Row label="Help"><button className="button ghost" onClick={() => envi.openUrl("https://docs.envisecrets.com")}>Read the docs</button></Row>
        </Section>
      </div>
    </div>
  );
}

function Section({ title, text, children, action }: { title: string; text?: string; children: React.ReactNode; action?: React.ReactNode }) {
  return <section className="settings-section"><div className="settings-head"><div><h2>{title}</h2>{text && <p className="muted">{text}</p>}</div>{action}</div><div className="settings-body">{children}</div></section>;
}

function Row({ label, text, children }: { label: string; text?: string; children: React.ReactNode }) {
  return <div className="setting-row"><span className="setting-label"><strong>{label}</strong>{text && <small>{text}</small>}</span><span className="setting-value">{children}</span></div>;
}

// Signs in a waiting `envi auth` (another machine, a server, a container) with the code it printed.
function ApproveCli() {
  const app = useApp();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useIntent("approve", () => input.current?.focus());
  return (
    <Section title="Approve a CLI sign-in" text="When envi auth runs somewhere else, it prints a code. Enter it here to sign that terminal in as you.">
      <form className="row" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try { await envi.approveCli(code); setDone(true); setCode(""); app.notify("That terminal is signed in."); } catch (err) { app.fail(err); }
        setBusy(false);
      }}>
        <Terminal className="faint" />
        <input ref={input} className="input mono code-input" placeholder="WXYZ-ABCD" aria-label="Code from the CLI" value={code} onChange={(e) => { setCode(e.target.value); setDone(false); }} spellCheck={false} />
        <button className="button primary" disabled={busy || !code.trim()}>{busy && <span className="spinner" />}Approve</button>
        {done && <span className="ok-text">Approved</span>}
      </form>
    </Section>
  );
}

function ApiKeys() {
  const app = useApp();
  const [keys, setKeys] = useState<ApiKey[] | null>(null);
  const [creating, setCreating] = useState(false);
  const load = useCallback(() => { envi.apiKeys().then(setKeys).catch((e) => { setKeys([]); app.fail(e); }); }, [app.fail]);
  useEffect(load, [load]);
  useChanged(load);
  return (
    <Section title="API keys" text="Personal keys for scripts and tools. A key can do what you can, up to its access, until it expires or you revoke it."
      action={<button className="button secondary" onClick={() => setCreating(true)}><Plus />New key</button>}>
      {!keys ? <Loading rows={2} /> : keys.length === 0 ? <p className="muted">No keys yet.</p> : (
        <div className="table keys">
          <div className="thead"><span>Name</span><span>Access</span><span>Last used</span><span>Expires</span><span /></div>
          {keys.map((k) => (
            <div className="trow" key={k.id}>
              <span><KeyRound className="faint" />{k.name}</span>
              <span>{k.permission}</span>
              <span className="muted">{k.last_used_at ? shortDate(k.last_used_at) : "Never"}</span>
              <span className="muted">{k.expires_at ? shortDate(k.expires_at) : "Never"}</span>
              <div className="row-actions visible">
                <button className="icon-button danger" aria-label={`Revoke ${k.name}`} title="Revoke" onClick={async () => {
                  try { await envi.revokeApiKey(k.id); app.notify(`Revoked ${k.name}.`); load(); } catch (e) { app.fail(e); }
                }}><Trash2 /></button>
              </div>
            </div>
          ))}
        </div>
      )}
      {creating && <NewKeySheet close={() => setCreating(false)} done={load} />}
    </Section>
  );
}

function NewKeySheet({ close, done }: { close: () => void; done: () => void }) {
  const [name, setName] = useState("");
  const [permission, setPermission] = useState("read");
  const [days, setDays] = useState("90");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [key, setKey] = useState<ApiKey | null>(null);
  if (key) return (
    <Sheet title="Key created" sub="Copy it now. It can't be shown again." onClose={close} footer={(finish) => <button type="button" className="button primary" onClick={finish}>Done</button>}>
      <Once value={key.secret ?? ""} note={<>Use it with <code>envi auth --key</code>, or exchange it at <code>POST /auth/api-key</code>.</>} />
    </Sheet>
  );
  return (
    <Sheet title="New API key" onClose={close} busy={busy} dirty={!!name}
      onSubmit={async () => {
        if (!name.trim()) return setError("Give it a name.");
        setBusy(true); setError("");
        try { setKey(await envi.createApiKey(name.trim(), permission, Number(days) * 86400)); done(); } catch (e) { setError(errorText(e)); }
        setBusy(false);
      }}
      footer={(_, cancel) => <SheetButtons cancel={cancel} busy={busy} label="Create key" />}>
      <Field label="Name"><input className="input" autoFocus placeholder="deploy script" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="Access"><Select label="Access" value={permission} onChange={setPermission} options={PERMISSIONS} /></Field>
      <Field label="Expires"><Select label="Expires" value={days} onChange={setDays} options={EXPIRY} /></Field>
      {error && <p className="error-text" role="alert">{error}</p>}
    </Sheet>
  );
}

function Password() {
  const app = useApp();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Section title="Password" text="At least 10 characters. Forgot it? Your admin can give you a new one.">
      <form className="row wrap" onSubmit={async (e) => {
        e.preventDefault();
        if (next.length < 10) return app.notify("The new password needs at least 10 characters.");
        setBusy(true);
        try { await envi.changePassword(current, next); setCurrent(""); setNext(""); app.notify("Password changed."); } catch (err) { app.fail(err); }
        setBusy(false);
      }}>
        <input className="input" type="password" placeholder="Current password" aria-label="Current password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
        <input className="input" type="password" placeholder="New password" aria-label="New password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
        <button className="button primary" disabled={busy || !current || !next}>{busy && <span className="spinner" />}Change password</button>
      </form>
    </Section>
  );
}
