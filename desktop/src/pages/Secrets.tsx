// The secrets of one environment: search, reveal, copy, edit in place, add several, import, delete with undo.
import { ClipboardList, Copy, Eye, EyeOff, KeyRound, Pencil, Plus, Search, Settings2, Trash2, Upload } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApp, useIntent } from "../app";
import { filterKeys, formatDotenv, keyProblem, parseDotenv } from "../lib/dotenv";
import { Env, envi, errorText, isStale } from "../lib/envi";
import { ConfirmSheet, Empty, Field, Kbd, Loading, MoreMenu, PageHead, Sheet, SheetButtons } from "../ui";

export function SecretsPage() {
  const app = useApp();
  const { env, envs, snap } = app;
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState<Set<string>>(new Set());
  const [active, setActive] = useState(0);
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState<Record<string, string> | null>(null);
  const [envSheet, setEnvSheet] = useState<"new" | "edit" | "delete" | null>(null);
  const [dragging, setDragging] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const table = useRef<HTMLDivElement>(null);
  const keys = useMemo(() => (snap ? filterKeys(snap.values, query) : []), [snap, query]);

  // Revealed values hide again when the environment changes or the window loses focus.
  useEffect(() => { setShown(new Set()); setQuery(""); setActive(0); setEditing(null); }, [env?.ID]);
  useEffect(() => {
    const hide = () => setShown(new Set());
    addEventListener("blur", hide);
    return () => removeEventListener("blur", hide);
  }, []);

  useIntent("new-secret", () => setAdding({}));
  useIntent("import", () => file.current?.click());
  useIntent("find", () => search.current?.focus());
  useIntent("new-environment", () => setEnvSheet("new"));
  useIntent("copy-env", () => copyEnv());

  const copy = useCallback(async (k: string) => {
    if (!snap) return;
    try { await envi.copy(snap.values[k]); app.notify(`Copied ${k}. The clipboard clears in 30 seconds.`); } catch (e) { app.fail(e); }
  }, [snap, app]);

  async function copyEnv() {
    if (!snap || !env) return;
    if (Object.keys(snap.values).length === 0) return app.notify(`${env.Name} has no secrets to copy.`);
    try { await envi.copy(formatDotenv(snap.values)); app.notify(`Copied ${env.Name} as .env. The clipboard clears in 30 seconds.`); } catch (e) { app.fail(e); }
  }

  // Deleting is immediate; Undo writes the value back.
  async function remove(k: string) {
    if (!env || !snap) return;
    const old = snap.values[k];
    const envId = env.ID;
    try {
      await envi.deleteSecret(envId, k);
      await app.reloadSnap();
      app.notify(`Deleted ${k}.`, { label: "Undo", run: async () => {
        try { await envi.setSecrets(envId, { [k]: old }); await app.reloadSnap(); app.notify(`Restored ${k}.`); } catch (e) { app.fail(e); }
      } });
    } catch (e) { app.fail(e); }
  }

  function toggle(k: string) {
    setShown((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });
  }

  async function openFile(f: File | undefined) {
    if (!f) return;
    const values = parseDotenv(await f.text());
    if (Object.keys(values).length === 0) return app.notify(`No KEY=value lines found in ${f.name}.`);
    setAdding(values);
  }

  // Keyboard: arrows move, Enter edits, Space reveals, Command-C copies, Delete deletes, / searches.
  function onKey(e: React.KeyboardEvent) {
    if (editing || (e.target as HTMLElement).tagName === "INPUT") return;
    const k = keys[active];
    if (e.key === "ArrowDown" || e.key === "j") { e.preventDefault(); setActive((i) => Math.min(i + 1, keys.length - 1)); }
    else if (e.key === "ArrowUp" || e.key === "k") { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
    else if (e.key === "/") { e.preventDefault(); search.current?.focus(); }
    else if (!k) return;
    else if (e.key === "Enter") { e.preventDefault(); setEditing(k); }
    else if (e.key === " ") { e.preventDefault(); toggle(k); }
    else if (e.key === "c" && e.metaKey && !getSelection()?.toString()) { e.preventDefault(); copy(k); }
    else if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); remove(k); }
  }

  if (!app.project) return <NoProject />;
  const total = snap ? Object.keys(snap.values).length : 0;

  return (
    <div className="page" onDragOver={(e) => { if (env) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false); }}
      onDrop={(e) => { e.preventDefault(); setDragging(false); openFile(e.dataTransfer.files[0]); }}>
      <PageHead title="Secrets" sub={env ? <>{app.project.Name} · {env.Name}{env.Production && <span className="badge prod">Production</span>}</> : app.project.Name}
        actions={<>
          <button className="button ghost" onClick={copyEnv} disabled={!total} title="Copy every secret as .env text (⇧⌘C)"><ClipboardList />Copy .env</button>
          <button className="button secondary" onClick={() => file.current?.click()} disabled={!env} title="Import a .env file (⌘O)"><Upload />Import</button>
          <button className="button accent" onClick={() => setAdding({})} disabled={!env || !snap} title="Add secrets (⌘N)"><Plus />Add secrets</button>
        </>} />
      <input ref={file} type="file" hidden onChange={(e) => { openFile(e.target.files?.[0]); e.target.value = ""; }} />

      <EnvTabs envs={envs} env={env} pick={app.pickEnv} onNew={() => setEnvSheet("new")}
        menu={env && <MoreMenu label={`${env.Name} settings`} items={[
          { label: "Rename or change type", icon: <Settings2 />, run: () => setEnvSheet("edit") },
          { label: `Delete ${env.Name}`, icon: <Trash2 />, danger: true, run: () => setEnvSheet("delete"), hidden: (envs?.length ?? 0) < 2 },
        ]} />} />

      {env?.Production && <div className="prod-strip">Production. Changes here reach live systems.</div>}

      <div className="content" onKeyDown={onKey}>
        {!env ? (envs ? <Empty icon={<KeyRound />} title="No environments" text="Add an environment to start storing secrets." action={<button className="button primary" onClick={() => setEnvSheet("new")}><Plus />New environment</button>} /> : <Loading />)
          : !snap ? <Loading />
          : total === 0 ? <Empty icon={<Upload />} title={`${env.Name} has no secrets yet`} text="Add them one by one, paste a whole .env, or drop a .env file anywhere here."
            action={<div className="row"><button className="button primary" onClick={() => setAdding({})}><Plus />Add secrets</button><button className="button secondary" onClick={() => file.current?.click()}><Upload />Import .env</button></div>} />
          : <>
            <div className="toolbar">
              <label className="search"><Search />
                <input ref={search} className="input" placeholder="Filter secrets" aria-label="Filter secrets" value={query} spellCheck={false}
                  onChange={(e) => { setQuery(e.target.value); setActive(0); }}
                  onKeyDown={(e) => { if (e.key === "Escape") { setQuery(""); table.current?.focus(); } if (e.key === "ArrowDown" || e.key === "Enter") { e.preventDefault(); table.current?.focus(); } }} />
                <Kbd>⌘F</Kbd>
              </label>
              <span className="meta">{total} {total === 1 ? "secret" : "secrets"} · revision {snap.revision}</span>
            </div>
            <div className="table secrets" role="grid" aria-label={`Secrets in ${env.Name}`} tabIndex={0} ref={table}>
              <div className="thead" role="row"><span role="columnheader">Name</span><span role="columnheader">Value</span><span /></div>
              {keys.length === 0 && <p className="table-empty">Nothing matches "{query.trim()}".</p>}
              {keys.map((k, i) => (
                <SecretRow key={k} name={k} value={snap.values[k]} shown={shown.has(k)} active={i === active} editing={editing === k}
                  select={() => setActive(i)} toggle={() => toggle(k)} copy={() => copy(k)} edit={() => setEditing(k)} remove={() => remove(k)}
                  stopEditing={() => { setEditing(null); table.current?.focus(); }} env={env} revision={snap.revision} />
              ))}
            </div>
            <p className="hint-line"><Kbd>↑</Kbd><Kbd>↓</Kbd> move <Kbd>↵</Kbd> edit <Kbd>space</Kbd> reveal <Kbd>⌘C</Kbd> copy <Kbd>⌫</Kbd> delete</p>
          </>}
      </div>

      {dragging && <div className="drop-hint"><Upload />Drop a .env file to add its secrets to {env?.Name}</div>}
      {adding && env && snap && <AddSheet env={env} existing={snap.values} revision={snap.revision} initial={adding} close={() => setAdding(null)} />}
      {envSheet === "new" && <EnvSheet close={() => setEnvSheet(null)} />}
      {envSheet === "edit" && env && <EnvSheet editing={env} close={() => setEnvSheet(null)} />}
      {envSheet === "delete" && env && <ConfirmSheet title={`Delete ${env.Name}?`} name={env.Name} action="Delete environment"
        warning="Every secret in it, and its history, goes with it. Other environments are untouched. This can't be undone."
        close={() => setEnvSheet(null)} run={async () => { await envi.deleteEnvironment(env.ID); app.reloadEnvs(); app.notify(`Deleted ${env.Name}.`); }} />}
    </div>
  );
}

export function EnvTabs({ envs, env, pick, onNew, menu }: { envs: Env[] | null; env?: Env; pick: (id: string) => void; onNew?: () => void; menu?: React.ReactNode }) {
  return (
    <div className="env-bar">
      <div className="tabs" role="tablist" aria-label="Environments">
        {envs?.map((x) => (
          <button key={x.ID} role="tab" aria-selected={x.ID === env?.ID} className={"tab" + (x.ID === env?.ID ? " active" : "")} onClick={() => pick(x.ID)}>
            <span className={"env-dot" + (x.Production ? " prod" : "")} />{x.Name}
          </button>
        ))}
        {onNew && <button className="tab add" onClick={onNew} aria-label="New environment" title="New environment (⌥⌘N)"><Plus /></button>}
      </div>
      {menu}
    </div>
  );
}

function SecretRow({ name, value, shown, active, editing, select, toggle, copy, edit, remove, stopEditing, env, revision }: {
  name: string; value: string; shown: boolean; active: boolean; editing: boolean; env: Env; revision: number;
  select: () => void; toggle: () => void; copy: () => void; edit: () => void; remove: () => void; stopEditing: () => void;
}) {
  const app = useApp();
  const [draft, setDraft] = useState(value);
  const [base, setBase] = useState(revision);
  const [busy, setBusy] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  // The draft and the revision it starts from are taken when editing begins. A background refresh must not
  // replace what is being typed, nor let the save skip the check for someone else's change.
  useEffect(() => { if (editing) { setDraft(value); setBase(revision); } }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (active) row.current?.scrollIntoView({ block: "nearest" }); }, [active]);
  const multiline = value.includes("\n") || draft.includes("\n");

  async function save() {
    if (draft === value) return stopEditing();
    setBusy(true);
    try {
      await envi.saveSecrets(env.ID, { [name]: draft }, base);
      await app.reloadSnap();
      app.notify(`Saved ${name}.`);
      stopEditing();
    } catch (e) {
      if (isStale(e)) { await app.reloadSnap(); app.notify("Someone else changed these secrets. Reloaded; save again to apply yours."); }
      else app.fail(e);
    }
    setBusy(false);
  }

  return (
    <div ref={row} className={"trow" + (active ? " active" : "") + (editing ? " editing" : "")} role="row" aria-selected={active} onMouseDown={select} onDoubleClick={() => !editing && edit()}>
      <code className="key" title={name}>{name}</code>
      {editing ? (
        <div className="inline-edit">
          {multiline
            ? <textarea className="input mono" rows={4} autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} spellCheck={false}
                onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); stopEditing(); } if (e.key === "Enter" && e.metaKey) save(); }} />
            : <input className="input mono" autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} spellCheck={false}
                onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); stopEditing(); } if (e.key === "Enter") save(); }} />}
          <button className="button primary small" onClick={save} disabled={busy}>{busy ? <span className="spinner" /> : "Save"}</button>
        </div>
      ) : (
        <code className={"value" + (shown ? " shown" : "")} onClick={toggle} title={shown ? "Click to hide" : "Click to reveal"}>
          {shown ? (value || <span className="muted">(empty)</span>) : "••••••••••••"}
        </code>
      )}
      {!editing && <div className="row-actions">
        <button className="icon-button" aria-label={shown ? `Hide ${name}` : `Reveal ${name}`} title={shown ? "Hide (space)" : "Reveal (space)"} onClick={toggle}>{shown ? <EyeOff /> : <Eye />}</button>
        <button className="icon-button" aria-label={`Copy ${name}`} title="Copy (⌘C)" onClick={copy}><Copy /></button>
        <button className="icon-button" aria-label={`Edit ${name}`} title="Edit (↵)" onClick={edit}><Pencil /></button>
        <button className="icon-button danger" aria-label={`Delete ${name}`} title="Delete (⌫)" onClick={remove}><Trash2 /></button>
      </div>}
    </div>
  );
}

type Pair = { key: string; value: string };

// Adds or replaces several secrets in one write. Pasting a .env into a name field fills one row per line.
export function AddSheet({ env, existing, revision, initial, close }: {
  env: Env; existing: Record<string, string>; revision: number; initial: Record<string, string>; close: () => void;
}) {
  const app = useApp();
  const start = Object.entries(initial).map(([key, value]) => ({ key, value }));
  const [pairs, setPairs] = useState<Pair[]>(start.length ? start : [{ key: "", value: "" }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const filled = pairs.filter((p) => p.key.trim());
  const replacing = filled.filter((p) => p.key.trim() in existing).length;
  const set = (i: number, patch: Partial<Pair>) => setPairs((ps) => ps.map((p, j) => (j === i ? { ...p, ...patch } : p)));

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
      await envi.saveSecrets(env.ID, values, revision);
      await app.reloadSnap();
      setBusy(false);
      app.notify(filled.length === 1 ? `Saved ${filled[0].key.trim()}.` : `Saved ${filled.length} secrets.`);
      done();
    } catch (e) {
      setBusy(false);
      if (isStale(e)) { setError("Someone changed these secrets while you were editing. They are reloaded; save again to apply yours."); app.reloadSnap(); }
      else setError(errorText(e));
    }
  }

  return (
    <Sheet title="Add secrets" sub={<>To <strong>{env.Name}</strong>{env.Production && <span className="badge prod">Production</span>}. Tip: paste a whole .env into a name field.</>}
      onClose={close} busy={busy} dirty={filled.length > 0 && start.length === 0} onSubmit={save}
      footer={(_, cancel) => <SheetButtons cancel={cancel} busy={busy} label={filled.length > 1 ? `Save ${filled.length} secrets` : "Save"} />}>
      <div className="pairs">
        <div className="pair-head"><span>Name</span><span>Value</span></div>
        {pairs.map((p, i) => (
          <div className="pair" key={i}>
            <input className="input mono" placeholder="API_KEY" aria-label={`Name ${i + 1}`} value={p.key} autoFocus={i === pairs.length - 1 && !p.key} spellCheck={false}
              onChange={(e) => set(i, { key: e.target.value })} onPaste={(e) => onPaste(i, e)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); setPairs((ps) => [...ps, { key: "", value: "" }]); } }} />
            <input className="input mono" placeholder="value" aria-label={`Value ${i + 1}`} value={p.value} spellCheck={false} onChange={(e) => set(i, { value: e.target.value })} />
            <button type="button" className="icon-button danger" aria-label={`Remove row ${i + 1}`} onClick={() => setPairs((ps) => (ps.length === 1 ? [{ key: "", value: "" }] : ps.filter((_, j) => j !== i)))}><Trash2 /></button>
          </div>
        ))}
      </div>
      <button type="button" className="button ghost start" onClick={() => setPairs((ps) => [...ps, { key: "", value: "" }])}><Plus />Add another</button>
      {replacing > 0 && <p className="muted small">{replacing === 1 ? "1 name already exists; its value will be replaced." : `${replacing} names already exist; their values will be replaced.`}</p>}
      {error && <p className="error-text" role="alert">{error}</p>}
    </Sheet>
  );
}

// Creates an environment, or renames one and sets whether it is production.
export function EnvSheet({ editing, close }: { editing?: Env; close: () => void }) {
  const app = useApp();
  const [name, setName] = useState(editing?.Name ?? "");
  const [production, setProduction] = useState(editing?.Production ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Sheet title={editing ? `Edit ${editing.Name}` : "New environment"} sub={editing ? undefined : `A separate set of secrets in ${app.project?.Name}.`} onClose={close} busy={busy}
      onSubmit={async (done) => {
        if (!name.trim() || !app.project) return setError("Enter a name.");
        setBusy(true); setError("");
        try {
          const env = editing ? await envi.updateEnvironment(editing.ID, name.trim(), production) : await envi.createEnvironment(app.project.ID, name.trim(), production);
          app.reloadEnvs();
          if (env?.ID) app.pickEnv(env.ID);
          app.notify(editing ? `Saved ${name.trim()}.` : `Created ${name.trim()}.`);
          setBusy(false); done();
        } catch (e) { setBusy(false); setError(errorText(e)); }
      }}
      footer={(_, cancel) => <SheetButtons cancel={cancel} busy={busy} label={editing ? "Save" : "Create environment"} />}>
      <Field label="Name"><input className="input" autoFocus placeholder="staging" value={name} onChange={(e) => setName(e.target.value)} spellCheck={false} /></Field>
      <label className="check">
        <input type="checkbox" checked={production} onChange={(e) => setProduction(e.target.checked)} />
        <span><strong>Production</strong><small>Members lose automatic access; each person needs their own grant.</small></span>
      </label>
      {error && <p className="error-text" role="alert">{error}</p>}
    </Sheet>
  );
}

export function NoProject() {
  const app = useApp();
  if (!app.projects) return <div className="page"><div className="content"><Loading /></div></div>;
  return (
    <div className="page"><div className="content center-content">
      <Empty icon={<KeyRound />} title="No projects yet" text={app.canCreateProject ? "A project holds environments, and each environment holds secrets." : "Ask your admin to give you a project."}
        action={app.canCreateProject ? <button className="button primary" onClick={() => app.ask("new-project")}><Plus />New project</button> : undefined} />
    </div></div>
  );
}
