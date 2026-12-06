// State both the window and the menu bar panel use: the signed-in account, the chosen project and
// environment, the theme, and the sign-in screen.
import { listen } from "@tauri-apps/api/event";
import { LogIn } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { DeviceCode, Env, envi, errorText, Project, Status } from "./lib/envi";
import { Mark } from "./ui";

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

const ignore = () => {};

export function useSelection(signedIn: boolean, onError: (e: unknown) => void = ignore) {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [envs, setEnvs] = useState<Env[] | null>(null);
  const [projectId, setProjectId] = useState(() => localStorage.getItem(PROJECT_KEY) ?? "");
  const [envId, setEnvId] = useState(() => localStorage.getItem(ENV_KEY) ?? "");
  const [envTick, setEnvTick] = useState(0);

  const reloadProjects = useCallback(async () => {
    if (!signedIn) return;
    try { setProjects(await envi.projects()); } catch (e) { onError(e); setProjects((p) => p ?? []); }
  }, [signedIn, onError]);
  useEffect(() => { reloadProjects(); }, [reloadProjects]);

  const project = projects?.find((p) => p.ID === projectId) ?? projects?.[0];
  useEffect(() => {
    if (!project) { setEnvs(projects ? [] : null); return; }
    let live = true;
    envi.environments(project.ID).then((e) => live && setEnvs(e)).catch((e) => { if (live) { setEnvs([]); onError(e); } });
    return () => { live = false; };
  }, [project?.ID, projects, envTick, onError]);
  const env = envs?.find((e) => e.ID === envId) ?? envs?.find((e) => !e.Production) ?? envs?.[0];

  const pickProject = useCallback((id: string) => { setProjectId(id); setEnvs(null); localStorage.setItem(PROJECT_KEY, id); }, []);
  const pickEnv = useCallback((id: string) => { setEnvId(id); localStorage.setItem(ENV_KEY, id); }, []);
  const reloadEnvs = useCallback(() => setEnvTick((n) => n + 1), []);

  // The other window changed the choice.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === PROJECT_KEY) setProjectId(e.newValue ?? "");
      if (e.key === ENV_KEY) setEnvId(e.newValue ?? "");
    };
    addEventListener("storage", onStorage);
    return () => removeEventListener("storage", onStorage);
  }, []);

  return { projects, envs, project, env, pickProject, pickEnv, reloadProjects, reloadEnvs };
}

// Light, dark, or whatever the system uses. Kept on this Mac only.
export type Theme = "system" | "light" | "dark";
const THEME_KEY = "envi.theme";

export function applyTheme(theme: Theme = (localStorage.getItem(THEME_KEY) as Theme) || "system") {
  if (theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem(THEME_KEY) as Theme) || "system");
  const pick = (t: Theme) => { setTheme(t); localStorage.setItem(THEME_KEY, t); applyTheme(t); };
  useEffect(() => {
    const onStorage = (e: StorageEvent) => { if (e.key === THEME_KEY) { setTheme((e.newValue as Theme) || "system"); applyTheme((e.newValue as Theme) || "system"); } };
    addEventListener("storage", onStorage);
    return () => removeEventListener("storage", onStorage);
  }, []);
  return [theme, pick] as const;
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
    <div className={"signin" + (compact ? " compact" : "")}>
      <div className="signin-card">
        <Mark size={compact ? 34 : 48} />
        <h1>{code ? "Check your browser" : "Welcome to Envi"}</h1>
        {code ? <>
          <p>Approve the sign-in there. It should show this code:</p>
          <div className="code-box" aria-label="Sign-in code">{code.user_code}</div>
          <p className="muted waiting"><span className="spinner" />Waiting for approval</p>
          <button className="button ghost" onClick={() => envi.openUrl(code.verification_uri_complete || code.verification_uri)}>Open the browser again</button>
        </> : <>
          <p>Your team's secrets, one click away. Signing in here also signs in the envi CLI on this Mac.</p>
          <button className="button primary large wide" onClick={start} disabled={busy}>{busy ? <span className="spinner" /> : <LogIn />}Sign in with your browser</button>
        </>}
        {error && <p className="error-text" role="alert">{error}</p>}
      </div>
    </div>
  );
}
