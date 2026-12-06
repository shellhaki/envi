// Pieces both the window and the menu bar panel use: the mark, sign-in, the signed-in account,
// the chosen project and environment, sheets and toasts.
import { listen } from "@tauri-apps/api/event";
import { LogIn } from "lucide-react";
import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { DeviceCode, Env, envi, errorText, Project, Status } from "./lib/envi";

export function Mark({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 256 256" aria-hidden="true">
      <defs>
        <linearGradient id="mark-ember" x1="22" y1="0" x2="234" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FF5A1F" /><stop offset=".55" stopColor="#FF9B3D" /><stop offset="1" stopColor="#FFC07A" />
        </linearGradient>
      </defs>
      <rect x="22" y="54.6" width="212" height="58" rx="29" fill="currentColor" />
      {[51.4, 128, 204.6].map((cx) => <circle key={cx} cx={cx} cy="168" r="29.4" fill="url(#mark-ember)" />)}
    </svg>
  );
}

// The signed-in state. It reloads when a sign-in ends or the person signs out, in this window or another.
export function useAccount() {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    envi.status().then((s) => { setStatus(s); setError(""); }).catch((e) => setError(errorText(e)));
  }, []);
  useEffect(() => {
    load();
    const off = listen("auth-changed", load);
    return () => { off.then((f) => f()); };
  }, [load]);
  return { status, error, reload: load };
}

// The project and environment in use, remembered between launches and shared by the window and the panel.
// Only ids are stored, never values.
const PROJECT_KEY = "envi.project";
const ENV_KEY = "envi.environment";

export function useSelection(signedIn: boolean) {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [envs, setEnvs] = useState<Env[] | null>(null);
  const [projectId, setProjectId] = useState(() => localStorage.getItem(PROJECT_KEY) ?? "");
  const [envId, setEnvId] = useState(() => localStorage.getItem(ENV_KEY) ?? "");
  const [error, setError] = useState("");

  const loadProjects = useCallback(() => {
    if (!signedIn) return;
    envi.projects().then((p) => { setProjects(p); setError(""); }).catch((e) => setError(errorText(e)));
  }, [signedIn]);
  useEffect(loadProjects, [loadProjects]);

  const project = projects?.find((p) => p.ID === projectId) ?? projects?.[0];
  useEffect(() => {
    if (!project) { setEnvs(projects ? [] : null); return; }
    let live = true;
    setEnvs(null);
    envi.environments(project.ID).then((e) => live && setEnvs(e)).catch((e) => live && setError(errorText(e)));
    return () => { live = false; };
  }, [project?.ID, projects]);
  const env = envs?.find((e) => e.ID === envId) ?? envs?.find((e) => !e.Production) ?? envs?.[0];

  const pickProject = (id: string) => { setProjectId(id); localStorage.setItem(PROJECT_KEY, id); };
  const pickEnv = (id: string) => { setEnvId(id); localStorage.setItem(ENV_KEY, id); };

  // The other window changed the choice.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === PROJECT_KEY) setProjectId(e.newValue ?? "");
      if (e.key === ENV_KEY) setEnvId(e.newValue ?? "");
    };
    addEventListener("storage", onStorage);
    return () => removeEventListener("storage", onStorage);
  }, []);

  return { projects, envs, project, env, pickProject, pickEnv, reloadProjects: loadProjects, error };
}

export function SignIn({ compact = false }: { compact?: boolean }) {
  const [code, setCode] = useState<DeviceCode | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const off = listen<{ ok: boolean; error?: string }>("auth-changed", (e) => {
      if (!e.payload.ok && e.payload.error) { setError(e.payload.error); setCode(null); }
    });
    return () => { off.then((f) => f()); };
  }, []);

  async function start() {
    setBusy(true); setError("");
    try { setCode(await envi.signIn()); } catch (e) { setError(errorText(e)); }
    setBusy(false);
  }

  return (
    <div className="signin">
      <div className="signin-card">
        <Mark size={compact ? 36 : 44} />
        <h1>Sign in to Envi</h1>
        {code ? <>
          <p>Your browser is open. Check that it shows this code, then approve.</p>
          <div className="code-box"><span className="kicker">Code</span><strong>{code.user_code}</strong></div>
          <p className="muted" style={{ display: "flex", gap: 8, alignItems: "center" }}><span className="spinner" />Waiting for approval</p>
          <button className="button ghost" onClick={() => envi.openUrl(code.verification_uri_complete || code.verification_uri)}>Open the browser again</button>
        </> : <>
          <p>One sign-in covers this app and the envi CLI on this Mac.</p>
          <button className="button primary wide" onClick={start} disabled={busy}>{busy ? <span className="spinner" /> : <LogIn />}Sign in with your browser</button>
        </>}
        {error && <p className="error-text" role="alert">{error}</p>}
      </div>
    </div>
  );
}

// A short message at the bottom. Errors stay longer than notices.
export function useToast() {
  const [toast, setToast] = useState<{ text: string; error: boolean } | null>(null);
  const timer = useRef<number>(undefined);
  const show = useCallback((text: string, error = false) => {
    clearTimeout(timer.current);
    setToast({ text, error });
    timer.current = window.setTimeout(() => setToast(null), error ? 6000 : 2600);
  }, []);
  const node = toast && <div className={"toast" + (toast.error ? " error" : "")} role={toast.error ? "alert" : "status"}>{toast.text}</div>;
  return { show, node };
}

const LEAVE_MS = 220;

// A dialog that slides in from the right. Closing slides it out first. Nothing closes while busy, and a
// sheet holding unsaved input asks before throwing it away. footer gets done(), which closes without asking.
export function Sheet({ title, sub, onClose, busy = false, dirty = false, children, footer }: {
  title: string; sub?: string; onClose: () => void; busy?: boolean; dirty?: boolean; children: ReactNode; footer: (done: () => void, cancel: () => void) => ReactNode;
}) {
  const [leaving, setLeaving] = useState(false);
  const [asking, setAsking] = useState(false);
  const done = useCallback(() => {
    if (leaving) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return onClose();
    setLeaving(true);
    setTimeout(onClose, LEAVE_MS);
  }, [leaving, onClose]);
  const cancel = useCallback(() => {
    if (busy || leaving) return;
    if (dirty && !asking) return setAsking(true);
    done();
  }, [busy, leaving, dirty, asking, done]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") asking ? setAsking(false) : cancel(); };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [cancel, asking]);
  return (
    <div className={"sheet-backdrop" + (leaving ? " leaving" : "")} onMouseDown={cancel}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.stopPropagation()}>
        <div className="sheet-head"><div><h2>{title}</h2>{sub && <p>{sub}</p>}</div></div>
        <div className="sheet-body">{children}</div>
        <div className="sheet-foot">
          {asking ? <>
            <span className="muted" style={{ marginRight: "auto", alignSelf: "center" }}>Discard what you typed?</span>
            <button className="button secondary" onClick={() => setAsking(false)}>Keep editing</button>
            <button className="button danger" onClick={done}>Discard</button>
          </> : footer(done, cancel)}
        </div>
      </div>
    </div>
  );
}
