// Every environment of the project side by side: which names are missing where, and which values differ.
import { ArrowLeftRight, Check, Eye, EyeOff, Plus, RefreshCw, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useChanged } from "../shared";
import { useApp } from "../app";
import { Env, envi, errorText } from "../lib/envi";
import { compareRows, matches } from "../lib/format";
import { Empty, Loading, PageHead, Segmented } from "../ui";
import { NoProject } from "./Secrets";

type Filter = "all" | "missing" | "different";

export function ComparePage() {
  const app = useApp();
  const envs = app.envs ?? [];
  const [values, setValues] = useState<Record<string, string>[] | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [reveal, setReveal] = useState(false);
  const [filling, setFilling] = useState<{ key: string; env: Env } | null>(null);
  const ids = envs.map((e) => e.ID).join(",");

  const load = useCallback(async () => {
    if (!ids) return;
    try { setValues((await Promise.all(ids.split(",").map((id) => envi.snapshot(id)))).map((s) => s.values)); }
    catch (e) { setValues([]); app.fail(e); }
  }, [ids, app.fail]);
  useEffect(() => { setValues(null); load(); }, [load]);
  useChanged(load);
  useEffect(() => {
    const hide = () => setReveal(false);
    addEventListener("blur", hide);
    return () => removeEventListener("blur", hide);
  }, []);

  const rows = useMemo(() => (values ? compareRows(values) : []), [values]);
  const shown = rows.filter((r) => (filter === "all" || r.state === filter) && matches(r.key, query));
  const counts = { missing: rows.filter((r) => r.state === "missing").length, different: rows.filter((r) => r.state === "different").length };

  if (!app.project) return <NoProject />;
  return (
    <div className="page">
      <PageHead title="Compare environments" sub="Spot a name that is missing somewhere before it breaks a deploy."
        actions={<>
          <button className="button ghost" onClick={() => setReveal(!reveal)}>{reveal ? <EyeOff /> : <Eye />}{reveal ? "Hide values" : "Show values"}</button>
          <button className="button secondary" onClick={load}><RefreshCw />Refresh</button>
        </>} />
      <div className="content">
        {envs.length < 2 ? <Empty icon={<ArrowLeftRight />} title="Only one environment" text="Add a second environment to compare them." action={<button className="button primary" onClick={() => { app.go("secrets"); app.ask("new-environment"); }}><Plus />New environment</button>} />
          : !values ? <Loading rows={8} />
          : <>
            <div className="toolbar">
              <Segmented label="Show" value={filter} onChange={setFilter} options={[
                { value: "all", label: `All ${rows.length}` },
                { value: "missing", label: `Missing ${counts.missing}` },
                { value: "different", label: `Different ${counts.different}` },
              ]} />
              <label className="search"><Search /><input className="input" placeholder="Filter names" aria-label="Filter names" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
            </div>
            {shown.length === 0 ? <Empty icon={<Check />} title={filter === "missing" ? "Nothing is missing" : filter === "different" ? "No differences" : "Nothing matches"} text={filter === "all" ? "Try another filter." : "Every environment lines up."} />
              : <div className="table compare" style={{ gridTemplateColumns: `minmax(180px, 1.2fr) repeat(${envs.length}, minmax(120px, 1fr))` } as React.CSSProperties}>
                <div className="thead"><span>Name</span>{envs.map((e) => <span key={e.ID}><span className={"env-dot" + (e.Production ? " prod" : "")} />{e.Name}</span>)}</div>
                {shown.map((r) => (
                  <div className={"trow " + r.state} key={r.key}>
                    <code className="key" title={r.key}>{r.key}{r.state !== "same" && <span className={"state " + r.state}>{r.state === "missing" ? "Missing" : "Differs"}</span>}</code>
                    {r.values.map((v, i) => v === undefined
                      ? <button key={i} className="cell missing" onClick={() => setFilling({ key: r.key, env: envs[i] })} title={`Add ${r.key} to ${envs[i].Name}`}><Plus />Add</button>
                      : <code key={i} className={"cell" + (reveal ? " shown" : "")} title={reveal ? v : "Click to copy"} onClick={async () => { await envi.copy(v); app.notify(`Copied ${r.key} from ${envs[i].Name}.`); }}>
                        {reveal ? (v || <span className="muted">(empty)</span>) : "••••••••"}
                      </code>)}
                  </div>
                ))}
              </div>}
          </>}
      </div>
      {filling && <Fill k={filling.key} env={filling.env} close={() => setFilling(null)} done={load} />}
    </div>
  );
}

// A small box to add one missing value to one environment.
function Fill({ k, env, close, done }: { k: string; env: Env; close: () => void; done: () => void }) {
  const app = useApp();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try { await envi.setSecrets(env.ID, { [k]: value }); app.notify(`Added ${k} to ${env.Name}.`); close(); done(); if (env.ID === app.env?.ID) app.reloadSnap(); }
    catch (err) { setError(errorText(err)); setBusy(false); }
  }
  return (
    <div className="palette-backdrop" onMouseDown={close}>
      <form className="popover-form" onMouseDown={(e) => e.stopPropagation()} onSubmit={save} onKeyDown={(e) => { if (e.key === "Escape") close(); }}>
        <h2>Add <code>{k}</code> to {env.Name}</h2>
        <input className="input mono" autoFocus placeholder="value" value={value} onChange={(e) => setValue(e.target.value)} spellCheck={false} />
        {error && <p className="error-text">{error}</p>}
        <div className="row end"><button type="button" className="button secondary" onClick={close}>Cancel</button><button className="button primary" disabled={busy}>{busy && <span className="spinner" />}Add</button></div>
      </form>
    </div>
  );
}
