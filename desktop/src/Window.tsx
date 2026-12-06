// The main window: projects down the side, environments as tabs, and the secrets of the chosen one.
import { Activity, Check, Copy, Eye, EyeOff, Folder, KeyRound, LogOut, Pencil, Plus, RefreshCw, Search, Trash2, Upload, BookOpen } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { filterKeys, keyProblem, parseDotenv, relativeTime } from "./lib/dotenv";
import { AuditEvent, Env, envi, EnviError, errorText, isStale, Project, Snapshot } from "./lib/envi";
import { Sheet, SignIn, useAccount, useSelection, useToast } from "./shared";

const DOCS_URL = "https://docs.envisecrets.com";

export default function Window() {
  const { status, error, reload } = useAccount();
  return <>
    <div className="titlebar-drag" data-tauri-drag-region />
    {!status ? <div className="center">{error ? <p className="error-text">{error}</p> : <span className="spinner" />}</div>
      : !status.signed_in ? <SignIn />
      : <Workspace email={status.me?.Email ?? ""} onSignedOut={reload} />}
  </>;
}

type View = "secrets" | "activity";

function Workspace({ email, onSignedOut }: { email: string; onSignedOut: () => void }) {
  const sel = useSelection(true);
  const toast = useToast();
  const [view, setView] = useState<View>("secrets");

  // Any command can find the session gone; then the window goes back to sign-in.
  const fail = useCallback((e: unknown) => {
    if ((e as EnviError)?.code === "not_signed_in") onSignedOut();
    else toast.show(errorText(e), true);
  }, [onSignedOut, toast.show]);

  async function signOut() {
    try { await envi.signOut(); } catch (e) { fail(e); }
  }

  return (
    <div className="app">
      <aside className="sidebar">
        <span className="kicker">Projects</span>
        <nav className="sidebar-list" aria-label="Projects">
          {!sel.projects && <span className="who">Loading…</span>}
          {sel.projects?.length === 0 && <span className="who">No projects yet. Create one with <code>envi init</code> or on the website.</span>}
          {sel.projects?.map((p) => (
            <button key={p.ID} className={"nav-item" + (p.ID === sel.project?.ID ? " active" : "")} onClick={() => sel.pickProject(p.ID)}>
              <Folder /><span>{p.Name}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          <button className="nav-item" onClick={() => envi.openUrl(DOCS_URL)}><BookOpen /><span>Docs</span></button>
          <button className="nav-item" onClick={signOut}><LogOut /><span>Sign out</span></button>
          <span className="who" title={email}>{email}</span>
        </div>
      </aside>

      <main className="main">
        {sel.error && !sel.project ? <div className="center"><p className="error-text">{sel.error}</p></div>
          : !sel.project ? <div className="center">{sel.projects ? <Empty icon={<Folder />} title="No projects yet" text="Run envi init in a project folder, or create one on the website." /> : <span className="spinner" />}</div>
          : <ProjectView key={sel.project.ID} project={sel.project} envs={sel.envs} env={sel.env} pickEnv={sel.pickEnv} view={view} setView={setView} fail={fail} notify={toast.show} />}
      </main>
      {toast.node}
    </div>
  );
}

function ProjectView({ project, envs, env, pickEnv, view, setView, fail, notify }: {
  project: Project; envs: Env[] | null; env?: Env; pickEnv: (id: string) => void;
  view: View; setView: (v: View) => void; fail: (e: unknown) => void; notify: (t: string) => void;
}) {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [adding, setAdding] = useState<Record<string, string> | null>(null);
  const [dragging, setDragging] = useState(false);

  const load = useCallback(() => {
    if (!env) return;
    envi.snapshot(env.ID).then(setSnap).catch(fail);
  }, [env?.ID, fail]);
  useEffect(() => { setSnap(null); load(); }, [load]);

  // Dropping a .env file opens it in the add sheet, so it can be checked before it is saved.
  async function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (!file || !env) return;
    const values = parseDotenv(await file.text());
    if (Object.keys(values).length === 0) return notify(`No KEY=value lines found in ${file.name}.`);
    setView("secrets");
    setAdding(values);
  }

  return (
    <div className="main" onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={(e) => { if (e.currentTarget === e.target) setDragging(false); }} onDrop={onDrop}>
      <header className="main-head">
        <div className="title-row">
          <h1>{project.Name}</h1>
          <button className={"button " + (view === "activity" ? "secondary" : "ghost")} onClick={() => setView(view === "activity" ? "secrets" : "activity")}>
            {view === "activity" ? <KeyRound /> : <Activity />}{view === "activity" ? "Secrets" : "Activity"}
          </button>
          {view === "secrets" && <button className="button accent" disabled={!env || !snap} onClick={() => setAdding({})}><Plus />Add secrets</button>}
        </div>
        {view === "secrets" && <div className="tabs" role="tablist" aria-label="Environments">
          {envs?.map((x) => (
            <button key={x.ID} role="tab" aria-selected={x.ID === env?.ID} className={"tab" + (x.ID === env?.ID ? " active" : "")} onClick={() => pickEnv(x.ID)}>
              {x.Name}{x.Production && <span className="badge prod">Prod</span>}
            </button>
          ))}
        </div>}
      </header>

      <div className="content">
        {view === "activity" ? <ActivityList orgId={project.OrgID} fail={fail} />
          : !env ? <div className="center">{envs ? <Empty icon={<KeyRound />} title="No environments" text="Add an environment on the website or with the CLI." /> : <span className="spinner" />}</div>
          : <SecretsTable env={env} snap={snap} reload={load} fail={fail} notify={notify} />}
      </div>

      {adding && env && snap && <AddSheet env={env} snap={snap} initial={adding} close={() => setAdding(null)} reload={load} fail={fail} notify={notify} />}
      {dragging && <div className="drop-hint">Drop a .env file to add its secrets to {env?.Name ?? "this environment"}</div>}
    </div>
  );
}

function SecretsTable({ env, snap, reload, fail, notify }: { env: Env; snap: Snapshot | null; reload: () => void; fail: (e: unknown) => void; notify: (t: string) => void }) {
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState<Set<string>>(new Set());
  const [copied, setCopied] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const keys = useMemo(() => (snap ? filterKeys(snap.values, query) : []), [snap, query]);

  // Revealed values hide again when the environment changes.
  useEffect(() => { setShown(new Set()); setQuery(""); }, [env.ID]);

  function toggle(k: string) {
    setShown((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });
  }

  async function copy(k: string) {
    if (!snap) return;
    try { await envi.copy(snap.values[k]); setCopied(k); notify(`Copied ${k}. The clipboard clears in 30 seconds.`); } catch (e) { fail(e); }
  }

  if (!snap) return <div className="center"><span className="spinner" /></div>;
  const total = Object.keys(snap.values).length;
  if (total === 0) return <Empty icon={<Upload />} title="No secrets yet" text={`Add secrets, or drop a .env file here to fill ${env.Name}.`} />;

  return <>
    <div className="toolbar">
      <label className="search"><Search /><input className="input" placeholder="Search secrets" aria-label="Search secrets" value={query} onChange={(e) => setQuery(e.target.value)} spellCheck={false} /></label>
      <button className="icon-button" aria-label="Reload" title="Reload" onClick={reload}><RefreshCw /></button>
      <span className="meta">{total} {total === 1 ? "secret" : "secrets"} · revision {snap.revision}</span>
    </div>
    <div className="table" role="table" aria-label={`Secrets in ${env.Name}`}>
      <div className="table-head" role="row"><span role="columnheader">Name</span><span role="columnheader">Value</span><span /></div>
      {keys.length === 0 && <p className="panel-empty">Nothing matches "{query.trim()}".</p>}
      {keys.map((k) => (
        <div className="table-row" role="row" key={k}>
          <code title={k}>{k}</code>
          <code className={"value" + (shown.has(k) ? " shown" : "")}>{shown.has(k) ? snap.values[k] || <span className="muted">(empty)</span> : "••••••••••••"}</code>
          <div className="row-actions">
            <button className="icon-button" aria-label={shown.has(k) ? `Hide ${k}` : `Reveal ${k}`} title={shown.has(k) ? "Hide" : "Reveal"} onClick={() => toggle(k)}>{shown.has(k) ? <EyeOff /> : <Eye />}</button>
            <button className="icon-button" aria-label={`Copy ${k}`} title="Copy" onClick={() => copy(k)}>{copied === k ? <Check /> : <Copy />}</button>
            <button className="icon-button" aria-label={`Edit ${k}`} title="Edit" onClick={() => setEditing(k)}><Pencil /></button>
            <button className="icon-button danger" aria-label={`Delete ${k}`} title="Delete" onClick={() => setDeleting(k)}><Trash2 /></button>
          </div>
        </div>
      ))}
    </div>
    {editing !== null && <EditSheet env={env} snap={snap} name={editing} close={() => setEditing(null)} reload={reload} fail={fail} notify={notify} />}
    {deleting !== null && <DeleteSheet env={env} name={deleting} close={() => setDeleting(null)} reload={reload} fail={fail} notify={notify} />}
  </>;
}

type Pair = { key: string; value: string };

function AddSheet({ env, snap, initial, close, reload, fail, notify }: {
  env: Env; snap: Snapshot; initial: Record<string, string>; close: () => void; reload: () => void; fail: (e: unknown) => void; notify: (t: string) => void;
}) {
  const start = Object.entries(initial).map(([key, value]) => ({ key, value }));
  const [pairs, setPairs] = useState<Pair[]>(start.length ? start : [{ key: "", value: "" }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const filled = pairs.filter((p) => p.key.trim());
  const replacing = filled.filter((p) => p.key.trim() in snap.values).length;
  const set = (i: number, patch: Partial<Pair>) => setPairs((ps) => ps.map((p, j) => (j === i ? { ...p, ...patch } : p)));

  // Pasting several KEY=value lines into a name field fills one row per line.
  function onPaste(i: number, e: React.ClipboardEvent) {
    const text = e.clipboardData.getData("text");
    if (!text.includes("=")) return;
    const parsed = Object.entries(parseDotenv(text)).map(([key, value]) => ({ key, value }));
    if (parsed.length === 0) return;
    e.preventDefault();
    setPairs((ps) => [...ps.slice(0, i), ...parsed, ...ps.slice(i + 1)].filter((p, j, all) => p.key || p.value || j === all.length - 1));
  }

  async function save(done: () => void) {
    const values: Record<string, string> = {};
    for (const p of filled) {
      const key = p.key.trim();
      const problem = keyProblem(key);
      if (problem) return setError(`${key}: ${problem}`);
      values[key] = p.value;
    }
    if (filled.length === 0) return setError("Add at least one name.");
    setBusy(true); setError("");
    try {
      await envi.saveSecrets(env.ID, values, snap.revision);
      setBusy(false);
      notify(filled.length === 1 ? `Saved ${filled[0].key.trim()}.` : `Saved ${filled.length} secrets.`);
      reload();
      done();
    } catch (e) {
      setBusy(false);
      if (isStale(e)) { setError("Someone changed these secrets while you were editing. They are reloaded; save again to apply yours."); reload(); }
      else fail(e);
    }
  }

  return (
    <Sheet title="Add secrets" sub={`To ${env.Name}${env.Production ? " (production)" : ""}. Paste a .env into a name field to fill several rows.`} onClose={close} busy={busy}
      dirty={filled.length > 0}
      footer={(done, cancel) => <>
        <button className="button secondary" onClick={cancel} disabled={busy}>Cancel</button>
        <button className="button primary" onClick={() => save(done)} disabled={busy}>{busy && <span className="spinner" />}Save {filled.length > 1 ? `${filled.length} secrets` : ""}</button>
      </>}>
      {pairs.map((p, i) => (
        <div className="pair" key={i}>
          <input className="input" placeholder="NAME" aria-label={`Name ${i + 1}`} value={p.key} autoFocus={i === pairs.length - 1 && !p.key} spellCheck={false}
            onChange={(e) => set(i, { key: e.target.value })} onPaste={(e) => onPaste(i, e)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); setPairs((ps) => [...ps, { key: "", value: "" }]); } }} />
          <input className="input" placeholder="value" aria-label={`Value ${i + 1}`} value={p.value} spellCheck={false} onChange={(e) => set(i, { value: e.target.value })} />
          <button className="icon-button danger" aria-label={`Remove row ${i + 1}`} onClick={() => setPairs((ps) => (ps.length === 1 ? [{ key: "", value: "" }] : ps.filter((_, j) => j !== i)))}><Trash2 /></button>
        </div>
      ))}
      <button className="button ghost" style={{ justifySelf: "start" }} onClick={() => setPairs((ps) => [...ps, { key: "", value: "" }])}><Plus />Add another</button>
      {replacing > 0 && <p className="muted" style={{ margin: 0, fontSize: 13 }}>{replacing === 1 ? "1 name already exists; its value will be replaced." : `${replacing} names already exist; their values will be replaced.`}</p>}
      {error && <p className="error-text" role="alert" style={{ margin: 0 }}>{error}</p>}
    </Sheet>
  );
}

function EditSheet({ env, snap, name, close, reload, fail, notify }: {
  env: Env; snap: Snapshot; name: string; close: () => void; reload: () => void; fail: (e: unknown) => void; notify: (t: string) => void;
}) {
  const [value, setValue] = useState(snap.values[name] ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(done: () => void) {
    setBusy(true); setError("");
    try {
      await envi.saveSecrets(env.ID, { [name]: value }, snap.revision);
      setBusy(false); notify(`Saved ${name}.`); reload(); done();
    } catch (e) {
      setBusy(false);
      if (isStale(e)) { setError("Someone changed these secrets while you were editing. They are reloaded; save again to apply yours."); reload(); }
      else fail(e);
    }
  }
  return (
    <Sheet title={`Edit ${name}`} sub={`In ${env.Name}${env.Production ? " (production)" : ""}.`} onClose={close} busy={busy} dirty={value !== (snap.values[name] ?? "")}
      footer={(done, cancel) => <>
        <button className="button secondary" onClick={cancel} disabled={busy}>Cancel</button>
        <button className="button primary" onClick={() => save(done)} disabled={busy}>{busy && <span className="spinner" />}Save</button>
      </>}>
      <label className="field">Value<textarea className="input mono" rows={6} autoFocus value={value} spellCheck={false} onChange={(e) => setValue(e.target.value)} /></label>
      {error && <p className="error-text" role="alert" style={{ margin: 0 }}>{error}</p>}
    </Sheet>
  );
}

function DeleteSheet({ env, name, close, reload, fail, notify }: { env: Env; name: string; close: () => void; reload: () => void; fail: (e: unknown) => void; notify: (t: string) => void }) {
  const [busy, setBusy] = useState(false);
  async function remove(done: () => void) {
    setBusy(true);
    try { await envi.deleteSecret(env.ID, name); setBusy(false); notify(`Deleted ${name}.`); reload(); done(); } catch (e) { setBusy(false); fail(e); }
  }
  return (
    <Sheet title={`Delete ${name}?`} sub={`It is removed from ${env.Name} for everyone. Anything that reads it will stop getting a value.`} onClose={close} busy={busy}
      footer={(done, cancel) => <>
        <button className="button secondary" onClick={cancel} disabled={busy}>Cancel</button>
        <button className="button danger" onClick={() => remove(done)} disabled={busy}>{busy && <span className="spinner" />}Delete</button>
      </>}>
      <code>{name}</code>
    </Sheet>
  );
}

function ActivityList({ orgId, fail }: { orgId: string; fail: (e: unknown) => void }) {
  const [events, setEvents] = useState<AuditEvent[] | null>(null);
  useEffect(() => { envi.activity(orgId).then(setEvents).catch((e) => { setEvents([]); fail(e); }); }, [orgId, fail]);
  if (!events) return <div className="center"><span className="spinner" /></div>;
  if (events.length === 0) return <Empty icon={<Activity />} title="No activity yet" text="Reads and changes to secrets show up here." />;
  return (
    <div className="timeline">
      {events.map((x, i) => {
        const kind = x.action.includes("delete") ? "delete" : x.action.includes("write") ? "write" : "read";
        const Icon = kind === "delete" ? Trash2 : kind === "write" ? Pencil : Eye;
        return (
          <div className="event" key={i}>
            <div className={"event-icon " + kind}><Icon /></div>
            <div className="event-body">
              <strong>{actionLabel(x.action)}</strong>
              <small>{x.actor || "Service token"} · {x.target_type}{x.target_id && <> · <code>{x.target_id.slice(0, 8)}</code></>}</small>
            </div>
            <span className="event-when" title={x.created_at}>{relativeTime(x.created_at)}</span>
          </div>
        );
      })}
    </div>
  );
}

// The same labels as the web dashboard's activity page.
const ACTIONS: Record<string, string> = { "secret.read": "Read secrets", "secret.write": "Updated secrets", "secret.delete": "Deleted a secret" };
function actionLabel(action: string) {
  return ACTIONS[action] || action.replace(/[._]/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

function Empty({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return <div className="empty">{icon}<strong>{title}</strong><span>{text}</span></div>;
}
