// The menu bar panel: find a secret and copy it, switch project or environment, approve a CLI sign-in.
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { AppWindow, Check, Copy, KeyRound, Search, Terminal } from "lucide-react";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { filterKeys } from "./lib/dotenv";
import { envi, errorText, Snapshot } from "./lib/envi";
import { Mark, SignIn, useAccount, useSelection } from "./shared";

export default function Panel() {
  const { status } = useAccount();
  if (!status) return <div className="panel"><div className="center"><span className="spinner" /></div></div>;
  if (!status.signed_in) return <div className="panel"><SignIn compact /></div>;
  return <SignedInPanel />;
}

function SignedInPanel() {
  const sel = useSelection(true);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [copied, setCopied] = useState("");
  const [approving, setApproving] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const envId = sel.env?.ID;

  const load = useCallback(() => {
    if (!envId) { setSnap(null); return; }
    envi.snapshot(envId).then((s) => { setSnap(s); setError(""); }).catch((e) => setError(errorText(e)));
  }, [envId]);
  useEffect(load, [load]);

  // Each time the panel opens: fresh values, an empty search with the cursor in it.
  useEffect(() => {
    const off = listen("panel-opened", () => {
      setQuery(""); setActive(0); setCopied(""); setApproving(false);
      sel.reloadProjects();
      load();
      search.current?.focus();
    });
    return () => { off.then((f) => f()); };
  }, [load, sel.reloadProjects]);

  const keys = useMemo(() => (snap ? filterKeys(snap.values, query) : []), [snap, query]);

  async function copy(key: string) {
    if (!snap) return;
    try {
      await envi.copy(snap.values[key]);
      setCopied(key);
    } catch (e) { setError(errorText(e)); }
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => Math.min(i + 1, keys.length - 1)); }
    if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
    if (e.key === "Enter" && keys[active]) { e.preventDefault(); copy(keys[active]); }
    if (e.key === "Escape") getCurrentWindow().hide();
  }

  const empty = !sel.projects ? null
    : sel.projects.length === 0 ? "No projects yet. Open Envi to create one."
    : snap && Object.keys(snap.values).length === 0 ? "No secrets in this environment yet."
    : snap && keys.length === 0 ? `Nothing matches "${query.trim()}".`
    : null;

  return (
    <div className="panel" onKeyDown={onKey}>
      <div className="panel-head">
        <div className="panel-brand"><Mark size={18} /><span className="grow">Envi</span>{sel.env?.Production && <span className="badge prod">Production</span>}</div>
        <div className="panel-pickers">
          <select className="select" aria-label="Project" value={sel.project?.ID ?? ""} onChange={(e) => sel.pickProject(e.target.value)}>
            {sel.projects?.map((p) => <option key={p.ID} value={p.ID}>{p.Name}</option>)}
          </select>
          <select className="select" aria-label="Environment" value={sel.env?.ID ?? ""} onChange={(e) => sel.pickEnv(e.target.value)}>
            {sel.envs?.map((x) => <option key={x.ID} value={x.ID}>{x.Name}</option>)}
          </select>
        </div>
        <label className="search">
          <Search />
          <input ref={search} className="input" autoFocus placeholder="Find a secret" aria-label="Find a secret" value={query}
            onChange={(e) => { setQuery(e.target.value); setActive(0); }} spellCheck={false} />
        </label>
      </div>

      <div className="panel-list" role="listbox" aria-label="Secrets">
        {error && <p className="panel-empty error-text">{error}</p>}
        {!error && !snap && !empty && <div className="panel-empty"><span className="spinner" style={{ display: "inline-block" }} /></div>}
        {!error && empty && <p className="panel-empty">{empty}</p>}
        {keys.map((k, i) => (
          <button key={k} role="option" aria-selected={i === active}
            className={"panel-row" + (i === active ? " active" : "") + (copied === k ? " copied" : "")}
            onMouseEnter={() => setActive(i)} onClick={() => copy(k)} title={`Copy ${k}`}>
            <KeyRound size={14} color="var(--faint)" aria-hidden="true" />
            <code>{k}</code>
            <span className="hint">{copied === k ? <><Check />Copied</> : <Copy />}</span>
          </button>
        ))}
      </div>

      <div className="panel-foot">
        {copied && <p className="panel-note muted">The clipboard clears in 30 seconds.</p>}
        {approving ? <ApproveCli done={() => setApproving(false)} /> : (
          <div className="panel-foot-row">
            <button className="button secondary" onClick={() => setApproving(true)}><Terminal />Approve CLI</button>
            <button className="button primary" onClick={() => envi.openMain()}><AppWindow />Open Envi</button>
          </div>
        )}
      </div>
    </div>
  );
}

// Signs in a waiting `envi auth` on another machine or terminal with the code it printed.
function ApproveCli({ done }: { done: () => void }) {
  const [code, setCode] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "ok">("idle");
  const [error, setError] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!code.trim()) return;
    setState("busy"); setError("");
    try {
      await envi.approveCli(code);
      setState("ok");
      setTimeout(done, 1600);
    } catch (err) { setError(errorText(err)); setState("idle"); }
  }
  return (
    <form className="panel-foot" style={{ padding: 0, border: 0 }} onSubmit={submit}>
      <div className="approve">
        <input className="input" autoFocus placeholder="WXYZ-ABCD" aria-label="Code from the CLI" value={code}
          onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); done(); } }} spellCheck={false} />
        <button className="button primary" disabled={state !== "idle" || !code.trim()}>{state === "busy" ? <span className="spinner" /> : "Approve"}</button>
      </div>
      {state === "ok" ? <p className="panel-note ok">The CLI is signed in.</p>
        : error ? <p className="panel-note error-text">{error}</p>
        : <p className="panel-note muted">Enter the code that <code>envi auth</code> printed.</p>}
    </form>
  );
}
