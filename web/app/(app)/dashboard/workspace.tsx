"use client";
import { Activity, ArrowRight, Check, Clipboard, ClipboardList, Clock, Eye, EyeOff, Folder, FolderPlus, KeyRound, Layers, Pencil, Plus, RefreshCw, Search, Shield, Trash2, Undo2, UploadCloud, UserPlus } from "lucide-react";
import { ClipboardEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import Greeting from "@/components/greeting";
import Palette from "./palette";
import Select from "@/components/select";
import Toast from "@/components/toast";
import { leave } from "@/lib/sheet";
import { shouldOpenPalette } from "@/lib/shortcuts";
import { filterKeys, formatDotenv, generateSecret, parseDotenv, putSecrets, relativeTime } from "@/lib/utils";

type Project = { ID: string; OrgID: string; Name: string; Description: string; Environments: number };
type Env = { ID: string; Name: string; Production: boolean };
type Snap = { values: Record<string, string>; revision: number };
type Event = { action: string; target_type: string; target_id: string; actor: string; created_at: string };
type AccessRequest = { id: string; project_id: string; project_name: string; environment_id: string; environment_name: string; email: string; created_at: string };
type Collaborator = { id: string; email: string; permission: string; environment_id?: string; status: "active" | "pending"; expires_at?: string };
type Page = "overview" | "secrets" | "projects" | "sharing" | "activity";

const PERM_ICON: Record<string, React.ReactNode> = { read: <Eye />, write: <Pencil />, manage: <Shield /> };

// One rotation per expiry, no matter how many requests notice at once. The
// page fires several fetches in parallel, so without this they each redeem the
// same single-use refresh token and all but one come back "authentication
// required" — a session that looks broken until you reload.
let rotating: Promise<boolean> | null = null;
function ensureSession() {
  rotating ??= fetch("/api/auth/refresh", { method: "POST" })
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => { rotating = null; });
  return rotating;
}

async function api<T>(path: string, init: RequestInit = {}) {
  const send = () => fetch("/api/envi" + path, { ...init, headers: { "Content-Type": "application/json", ...init.headers } });
  let r = await send();
  if (r.status === 401 && await ensureSession()) r = await send();
  const b = await r.json().catch(() => ({}));
  // Status travels with the error so callers can branch on it rather than
  // matching on message text.
  if (!r.ok) throw Object.assign(new Error(b.error || "Request failed"), { status: r.status });
  return b as T;
}

const TITLES: Record<Page, string> = { overview: "Overview", secrets: "Secrets", projects: "Projects", sharing: "Access", activity: "Audit log" };
const SUBTITLES: Record<Page, string> = {
  overview: "Your workspace at a glance.",
  secrets: "Encrypted values in this project, for the selected environment.",
  projects: "Pick a project to open its secrets.",
  sharing: "Who can open this project.",
  activity: "Every read and change, in one feed.",
};
function actionLabel(a: string) {
  const m: Record<string, string> = { "secret.read": "Read secrets", "secret.write": "Updated secrets", "secret.delete": "Deleted a secret" };
  return m[a] || a.replace(/[._]/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

// The dashboard pages are thin routes; Workspace lives in the layout and reads
// the path, so switching pages keeps every loaded list instead of refetching
// the project -> environment -> secrets waterfall from scratch.
const PAGES: Record<string, Page> = { "/dashboard": "overview", "/dashboard/secrets": "secrets", "/dashboard/projects": "projects", "/dashboard/sharing": "sharing", "/dashboard/activity": "activity" };

// instance is a self-hosted server with password sign-in, where only the admin creates projects
// and people get access from the Users page rather than by email.
export default function Workspace({ name, instance = false, admin = false }: { name: string; instance?: boolean; admin?: boolean }) {
  const canCreate = !instance || admin;
  const path = usePathname().replace(/\/$/, "");
  const page = PAGES[path] ?? "overview";
  // Pages with their own route render themselves; this component must not
  // also draw the overview under them, which is what the fallback above would
  // otherwise do for any path it does not know.
  const ownRoute = path === "/dashboard/billing" || path === "/dashboard/users";
  const [projects, setProjects] = useState<Project[]>([]);
  const [project, setProject] = useState<Project>();
  // A project has many environments — dev, prod, whatever you name them — each
  // holding its own secrets. The default is simply the first one created,
  // which is the order the API returns them in.
  const [envs, setEnvs] = useState<Env[]>([]);
  const [env, setEnv] = useState<Env>();
  const [snap, setSnap] = useState<Snap>({ values: {}, revision: 0 });
  const [events, setEvents] = useState<Event[]>([]);
  const [collaborators, setCollaborators] = useState<Collaborator[]>([]);
  // Open access requests on every project you manage, not only the selected one.
  const [requests, setRequests] = useState<AccessRequest[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [reveal, setReveal] = useState(new Set<string>());
  const [copied, setCopied] = useState("");
  const [copiedAll, setCopiedAll] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [modal, setModal] = useState<"project" | "secret" | "share" | "import" | "environment">();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const router = useRouter();
  // Cmd/Ctrl+K opens the palette from anywhere readable; typing stays typing.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (shouldOpenPalette(e)) setPaletteOpen(true);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // Inline editing: the row being changed and its draft. Saving writes a new
  // version; Undo (or Escape) drops the draft. Cmd/Ctrl+Enter saves.
  const [inlineKey, setInlineKey] = useState<string>();
  const [draft, setDraft] = useState("");
  const [quickKey, setQuickKey] = useState("");
  const [quickValue, setQuickValue] = useState("");
  const [quickError, setQuickError] = useState("");
  const [importPrefill, setImportPrefill] = useState("");
  const [deletingEnv, setDeletingEnv] = useState<Env>();
  const [deleting, setDeleting] = useState<Project>();
  // Only projects in the viewer's own org offer delete; the server enforces
  // owner/admin regardless, this just avoids a button that can only fail.
  const [myOrg, setMyOrg] = useState<string>();
  // Every list starts in flight rather than empty. Without this, the first
  // paint renders "No projects yet" against state that simply hasn't been
  // fetched, which reads as a bug rather than as loading.
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [loadingEnv, setLoadingEnv] = useState(true);
  const [loadingSecrets, setLoadingSecrets] = useState(true);
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [loadingCollaborators, setLoadingCollaborators] = useState(true);

  const loadProjects = useCallback(() => {
    setLoadingProjects(true);
    api<{ OrganizationID: string }>("/me").then((m) => setMyOrg(m.OrganizationID)).catch(() => {});
    return api<Project[]>("/projects").then((x) => {
      const list = x ?? [];
      setProjects(list);
      setProject((p) => list.find((i) => i.ID === p?.ID) || list[0]);
      // Nothing to select means the env/secret fetches below never run, so
      // release their spinners here or they would hang forever.
      if (!list.length) { setLoadingEnv(false); setLoadingSecrets(false); }
    }).catch((e) => { setError(e.message); setLoadingEnv(false); setLoadingSecrets(false); })
      .finally(() => setLoadingProjects(false));
  }, []);
  useEffect(() => {
    const id = requestAnimationFrame(() => void loadProjects());
    return () => cancelAnimationFrame(id);
  }, [loadProjects]);

  // Resolve the project's single environment, provisioning one on the fly if the
  // project has none. New envs are non-production so access is never denied.
  const loadEnv = useCallback(() => {
    if (!project) { setEnv(undefined); setLoadingEnv(false); return Promise.resolve(); }
    setLoadingEnv(true);
    const pid = project.ID;
    return api<Env[]>(`/projects/${pid}/environments`).then(async (x) => {
      let list = x ?? [];
      if (!list.length) {
        // A read-only collaborator may not create one. That is not an error to
        // show them — the project simply has nothing in it yet.
        const created = await api<Env>(`/projects/${pid}/environments`, { method: "POST", body: JSON.stringify({ name: "default", is_production: false }) })
          .catch((err: Error & { status?: number }) => { if (err.status === 403) return undefined; throw err; });
        list = created ? [created] : [];
      }
      setEnvs(list);
      setEnv((e) => list.find((i) => i.ID === e?.ID) || list[0]);
    }).catch((e) => setError(e.message)).finally(() => setLoadingEnv(false));
  }, [project]);
  useEffect(() => {
    const id = requestAnimationFrame(() => void loadEnv());
    return () => cancelAnimationFrame(id);
  }, [loadEnv]);

  const loadSecrets = useCallback(() => {
    if (!env) { setSnap({ values: {}, revision: 0 }); setLoadingSecrets(false); return; }
    setLoadingSecrets(true);
    api<Snap>(`/environments/${env.ID}/secrets/snapshot`).then((x) => setSnap({ values: x?.values ?? {}, revision: x?.revision ?? 0 }))
      .catch((e) => setError(e.message)).finally(() => setLoadingSecrets(false));
  }, [env]);
  useEffect(() => {
    const id = requestAnimationFrame(() => loadSecrets());
    return () => cancelAnimationFrame(id);
  }, [loadSecrets]);
  // Revealed keys are tracked by name, so they have to be forgotten when the
  // environment changes: revealing DATABASE_URL in dev must not silently
  // un-mask the production one the moment you switch to it.
  const [revealedIn, setRevealedIn] = useState(env?.ID);
  if (revealedIn !== env?.ID) { setRevealedIn(env?.ID); setReveal(new Set()); }

  const loadEvents = useCallback(() => {
    if (!project) { setEvents([]); setLoadingEvents(false); return; }
    setLoadingEvents(true);
    api<Event[]>(`/orgs/${project.OrgID}/audit-events`).then((x) => setEvents(x ?? []))
      .catch((e) => setError(e.message)).finally(() => setLoadingEvents(false));
  }, [project]);
  useEffect(() => {
    if (page !== "activity" && page !== "overview") return;
    const id = requestAnimationFrame(() => loadEvents());
    return () => cancelAnimationFrame(id);
  }, [page, loadEvents]);

  const loadCollaborators = useCallback(() => {
    if (!project) { setCollaborators([]); setLoadingCollaborators(false); return; }
    setLoadingCollaborators(true);
    api<Collaborator[]>(`/projects/${project.ID}/collaborators`).then((x) => setCollaborators(x ?? []))
      .catch((e) => setError(e.message)).finally(() => setLoadingCollaborators(false));
  }, [project]);
  useEffect(() => {
    if (page !== "sharing") return;
    // Deferred a frame: these loaders can reset state synchronously (no
    // project selected), and that needs to land outside the effect's own
    // synchronous pass.
    const id = requestAnimationFrame(() => loadCollaborators());
    api<AccessRequest[]>("/access-requests").then((x) => setRequests(x ?? [])).catch(() => {});
    return () => cancelAnimationFrame(id);
  }, [page, loadCollaborators]);

  async function decide(r: AccessRequest, approve: boolean, permission = "read") {
    try {
      await api(`/access-requests/${r.id}/${approve ? "approve" : "deny"}`, { method: "POST", body: JSON.stringify(approve ? { permission } : {}) });
      setRequests((prev) => prev.filter((x) => x.id !== r.id));
      setNotice(approve ? `${r.email} has ${permission} access to ${r.project_name}.` : `Declined ${r.email}'s request.`);
      if (approve && project?.ID === r.project_id) loadCollaborators();
    } catch (e) { setError((e as Error).message); }
  }

  // Project and environment resolve as a waterfall, so anything downstream of
  // them is still loading while either is in flight.
  const contextLoading = loadingProjects || loadingEnv;
  // Events are org-wide and refetched on each visit to overview or activity.
  // Keep showing the last list while that runs; only an empty one waits.
  const eventsPending = (contextLoading || loadingEvents) && !events.length;

  async function deleteEnvironment(e: Env) {
    await api(`/environments/${e.ID}`, { method: "DELETE" });
    setDeletingEnv(undefined);
    setNotice(`Deleted environment ${e.Name}.`);
    // Fall back to the default (first created) environment.
    setEnv(undefined);
    await loadEnv();
  }

  async function deleteProject(p: Project) {
    await api(`/projects/${p.ID}`, { method: "DELETE" });
    setDeleting(undefined);
    setNotice(`Deleted ${p.Name}.`);
    await loadProjects();
  }

  async function revokeCollaborator(c: Collaborator) {
    if (!project || !confirm(c.status === "pending" ? `Cancel the invitation to ${c.email}?` : `Remove ${c.email}'s access?`)) return;
    try {
      const path = c.status === "pending" ? `/projects/${project.ID}/invitations/${c.id}` : `/projects/${project.ID}/collaborators/${c.id}`;
      await api(path, { method: "DELETE" });
      setCollaborators((prev) => prev.filter((x) => x.id !== c.id));
      setNotice(c.status === "pending" ? `Cancelled the invitation to ${c.email}.` : `Removed ${c.email}'s access.`);
    } catch (e) { setError((e as Error).message); }
  }

  const keys = useMemo(() => filterKeys(snap.values, query), [snap, query]);

  async function submit(type: string, data: Record<string, string>) {
    if (type === "project") {
      const me = await api<{ OrganizationID: string }>("/me");
      const created = await api<Project>("/projects", { method: "POST", body: JSON.stringify({ org_id: me.OrganizationID, name: data.name, description: data.description ?? "" }) });
      await loadProjects();
      if (created?.ID) setProject(created);
      setNotice(`Created project ${data.name}.`);
    }
    if (type === "secret" && env) {
      const existed = data.key in snap.values;
      const values = { ...snap.values, [data.key]: data.value ?? "" };
      const x = await api<{ revision: number }>(`/environments/${env.ID}/secrets/snapshot`, { method: "PUT", body: JSON.stringify({ values, expected_revision: snap.revision }) });
      setSnap({ values, revision: x.revision });
      setNotice(`${existed ? "Updated" : "Added"} ${data.key}.`);
    }
    if (type === "environment" && project) {
      const created = await api<Env>(`/projects/${project.ID}/environments`, { method: "POST", body: JSON.stringify({ name: data.name, is_production: data.is_production === "on" }) });
      await loadEnv();
      setEnv(created);
      setNotice(`Created environment ${created.Name}.`);
    }
    if (type === "share" && project && env) {
      await api<{ Token: string }>(`/projects/${project.ID}/invitations`, { method: "POST", body: JSON.stringify({ email: data.email, environment_id: env.ID, permission: data.permission }) });
      setNotice(`Invitation sent to ${data.email}. They can accept it even without an existing account.`);
      loadCollaborators();
    }
    leave(() => { setModal(undefined); })();
  }

  // importValues merges parsed KEY=VALUE pairs into the current project.
  // Throws on failure so both the drop target and the import dialog can react.
  async function importValues(incoming: Record<string, string>, verb = "Imported") {
    if (!env) throw new Error("Select a project first.");
    const count = Object.keys(incoming).length;
    if (!count) throw new Error("No secrets found in that file.");
    const values = { ...snap.values, ...incoming };
    const x = await api<{ revision: number }>(`/environments/${env.ID}/secrets/snapshot`, { method: "PUT", body: JSON.stringify({ values, expected_revision: snap.revision }) });
    setSnap({ values, revision: x.revision });
    setNotice(`${verb} ${count} secret${count > 1 ? "s" : ""} in ${project?.Name ?? "project"}.`);
  }
  // saveToEnvs writes the same secrets to every selected environment, one
  // snapshot at a time. It names where it stopped when one fails halfway, so
  // a partial save never reads as a full one.
  async function saveToEnvs(incoming: Record<string, string>, envIds: string[]) {
    const count = Object.keys(incoming).length;
    if (!count) throw new Error("Add at least one secret.");
    const saved: string[] = [];
    for (const id of envIds) {
      const name = envs.find((e) => e.ID === id)?.Name ?? "an environment";
      try {
        await putSecrets(api, id, incoming);
        saved.push(name);
      } catch (e) {
        const done = saved.length ? `Saved to ${saved.join(", ")}; ` : "";
        throw new Error(`${done}${name} failed: ${(e as Error).message}`);
      }
    }
    if (env?.ID && envIds.includes(env.ID)) void loadSecrets();
    setNotice(`Saved ${count} secret${count > 1 ? "s" : ""} to ${saved.join(", ")}.`);
  }
  async function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    try { await importValues(parseDotenv(await file.text())); } catch (x) { setError((x as Error).message); }
  }

  function toggleReveal(k: string) { setReveal((prev) => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n; }); }
  // Bulk reveal is a one-shot setter, not a mode: afterwards every row still toggles on its own.
  function toggleAll() { setReveal((prev) => (prev.size === keys.length && keys.length > 0 ? new Set() : new Set(keys))); }

  function startInline(k: string) { setInlineKey(k); setDraft(snap.values[k] ?? ""); }
  function cancelInline() { setInlineKey(undefined); }
  // saveInline writes one row's draft as a new version, like the edit dialog did.
  async function saveInline(k: string) {
    if (!env || draft === (snap.values[k] ?? "")) { setInlineKey(undefined); return; }
    try {
      const values = { ...snap.values, [k]: draft };
      const x = await api<{ revision: number }>(`/environments/${env.ID}/secrets/snapshot`, { method: "PUT", body: JSON.stringify({ values, expected_revision: snap.revision }) });
      setSnap({ values, revision: x.revision });
      setNotice(`Updated ${k}.`);
    } catch (e) { setError((e as Error).message); return; }
    setInlineKey(undefined);
  }
  // quickAdd saves the quick-add row; pasting several .env lines opens the
  // import panel with them prefilled instead.
  async function quickAdd() {
    const key = quickKey.trim();
    if (!key) { setQuickError("Enter a key first."); return; }
    if (!env) { setQuickError("Select a project first."); return; }
    setQuickError("");
    try {
      const values = { ...snap.values, [key]: quickValue };
      const x = await api<{ revision: number }>(`/environments/${env.ID}/secrets/snapshot`, { method: "PUT", body: JSON.stringify({ values, expected_revision: snap.revision }) });
      setSnap({ values, revision: x.revision });
      setNotice(`Added ${key}.`);
      setQuickKey(""); setQuickValue("");
    } catch (e) { setQuickError((e as Error).message); }
  }
  function quickPaste(e: React.ClipboardEvent<HTMLInputElement>) {
    const text = e.clipboardData.getData("text");
    if (!text.includes("=") && !text.includes("\n")) return;
    const entries = Object.entries(parseDotenv(text));
    if (!entries.length) return;
    e.preventDefault();
    if (entries.length === 1) {
      const [[k, v]] = entries;
      setQuickKey(k); setQuickValue(v); setQuickError("");
    } else {
      setImportPrefill(text);
      setModal("import");
    }
  }
  // The value alone, with no KEY= in front: a single secret is copied to be
  // pasted into a field that wants only the value.
  async function copy(k: string) {
    try {
      // A row being edited copies its draft; the draft is what will be saved.
      await navigator.clipboard.writeText(inlineKey === k ? draft : snap.values[k]);
    } catch {
      // Without this the click does nothing at all and the icon never flips,
      // which reads as a broken button rather than a blocked clipboard.
      setError("Your browser blocked the clipboard. Reveal the value and copy it by hand.");
      return;
    }
    setCopied(k);
    setTimeout(() => setCopied((c) => (c === k ? "" : c)), 1200);
  }

  // copyAll puts the whole environment on the clipboard as .env text, which is
  // the format Vercel, Netlify, Render and Fly all accept pasted in bulk. It
  // ignores the key filter: "all" means all, not all of what is on screen.
  async function copyAll() {
    const count = Object.keys(snap.values).length;
    if (!count) return;
    try {
      await navigator.clipboard.writeText(formatDotenv(snap.values) + "\n");
      setCopiedAll(true);
      setTimeout(() => setCopiedAll(false), 1200);
      setNotice(`Copied ${count} secret${count > 1 ? "s" : ""} as .env. Paste them into your deployment platform.`);
    } catch {
      setError("Your browser blocked the clipboard. Copy the values one at a time instead.");
    }
  }
  // copyKey puts a key name (not its value) on the clipboard, for pasting
  // into code or the terminal. Values copy from their own row instead.
  async function copyKey(k: string) {
    try {
      await navigator.clipboard.writeText(k);
    } catch {
      setError("Your browser blocked the clipboard. Copy the key by hand.");
      return;
    }
    setCopied(k);
    setTimeout(() => setCopied((c) => (c === k ? "" : c)), 1200);
  }
  async function removeKey(k: string) {
    if (!env || !confirm(`Delete ${k}?`)) return;
    try { await api(`/environments/${env.ID}/secrets/${encodeURIComponent(k)}`, { method: "DELETE" }); loadSecrets(); setNotice(`Deleted ${k}.`); } catch (e) { setError((e as Error).message); }
  }

  const showContext = page !== "projects";
  const titleAction = page === "projects" ? (canCreate ? <button className="button primary" onClick={() => setModal("project")}><Plus />New project</button> : null)
    : page === "sharing" ? (instance
      ? (admin ? <Link className="button primary" href="/dashboard/users"><UserPlus />Give access</Link> : null)
      : <button className="button primary" onClick={() => setModal("share")} disabled={!project}><UserPlus />Invite</button>)
    : page === "activity" ? <button className="button secondary" onClick={() => loadEvents()}><RefreshCw />Refresh</button>
    : null;

  if (ownRoute) return null;
  return <main className="product-page">
    {page === "overview"
      ? <div className="page-title overview-title"><Greeting name={name} />{canCreate && <button className="button primary" onClick={() => setModal("project")}><Plus />New project</button>}</div>
      : <div className="page-title">
        <div><span className="eyebrow">Workspace</span><h1>{TITLES[page]}</h1><p>{SUBTITLES[page]}</p></div>
        {titleAction}
      </div>}

    {showContext && <div className="context-bar">
      {/* The project is entered from the Projects page, not picked here: every
          page below lives inside the selected project, the way secrets belong
          to a project rather than floating beside it. */}
      <div className="field field-grow">
        <span>Project</span>
        {project
          ? <div className="project-current"><strong>{project.Name}</strong>{project.Description && <span className="project-desc">{project.Description}</span>}<Link className="button ghost" href="/dashboard/projects">Switch</Link></div>
          : <Link className="button secondary" href="/dashboard/projects">{loadingProjects ? "Loading…" : "Choose a project"}</Link>}
      </div>
      <div className="field field-grow">
        <span>Environment{env?.Production && <span className="badge prod">Production</span>}</span>
        <Select
          ariaLabel="Environment"
          placeholder={contextLoading ? "Loading…" : envs.length ? "Select an environment" : "No environments yet"}
          value={env?.ID || ""}
          options={envs.map((e) => ({ value: e.ID, label: e.Name }))}
          onChange={(id) => setEnv(envs.find((e) => e.ID === id))}
        />
      </div>
      <div className="context-actions">
        <button className="button secondary" onClick={() => setModal("environment")} disabled={!project}><Plus />New environment</button>
        {env && envs.length > 1 && <button className="icon-btn danger" title={`Delete ${env.Name}`} aria-label={`Delete environment ${env.Name}`} onClick={() => setDeletingEnv(env)}><Trash2 /></button>}
      </div>
    </div>}

    <div className="toast-stack">
      {error && <Toast key={"e" + error} kind="error" message={error} onClose={() => setError("")} />}
      {notice && <Toast key={"n" + notice} kind="notice" message={notice} onClose={() => setNotice("")} />}
    </div>

    {page === "overview" && <>
      <div className="stat-cards">
        <Stat icon={<Folder />} label="Projects" value={projects.length} loading={loadingProjects} />
        <Stat icon={<Layers />} label="Environments" value={envs.length} loading={contextLoading} />
        <Stat icon={<KeyRound />} label="Secrets" value={Object.keys(snap.values).length} loading={contextLoading || loadingSecrets} />
        <Stat icon={<Activity />} label="Last change" value={events[0] ? relativeTime(events[0].created_at) : "None yet"} loading={eventsPending} />
      </div>
      <div className="overview-grid">
        <section className="panel">
          <div className="panel-head"><h2>Recent activity</h2><Link className="button ghost" href="/dashboard/activity">View all<ArrowRight /></Link></div>
          {eventsPending ? <Skeleton rows={4} label="Loading activity" /> : events.length ? <Timeline events={events.slice(0, 5)} />
            : <Empty icon={<Activity />} title="No activity yet" text="Reads, writes, and deletes on your secrets will show up here." />}
        </section>
        <div className="overview-side">
          <section className="panel">
            <div className="panel-head"><h2>Environments</h2><button className="button ghost" onClick={() => setModal("environment")} disabled={!project}><Plus />New</button></div>
            {contextLoading ? <Skeleton rows={3} label="Loading environments" /> : envs.length ? <div className="env-list">
              {envs.map((e) => <button key={e.ID} className={"env-item" + (e.ID === env?.ID ? " active" : "")} onClick={() => setEnv(e)} aria-pressed={e.ID === env?.ID}>
                <span className="env-dot" />{e.Name}{e.Production && <span className="badge prod">Production</span>}
              </button>)}
            </div> : <Empty icon={<Layers />} title="No environments" text="Create a project to get a default environment." />}
          </section>
          <section className="panel quick-panel">
            <div className="panel-head"><h2>Quick actions</h2></div>
            <div className="quick-list">
              <button onClick={() => setModal("secret")} disabled={!project}><Plus />Add a secret</button>
              <button onClick={() => setModal("import")} disabled={!project}><UploadCloud />Import a .env file</button>
              {instance
                ? admin && <Link href="/dashboard/users"><UserPlus />Give someone access</Link>
                : <button onClick={() => setModal("share")} disabled={!project}><UserPlus />Invite a collaborator</button>}
              {canCreate && <button onClick={() => setModal("project")}><FolderPlus />New project</button>}
            </div>
          </section>
        </div>
      </div>
    </>}

    {page === "secrets" && <section className={"panel drop-target" + (dragging ? " dragging" : "")}
      onDragOver={(e) => { if (project) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={() => setDragging(false)} onDrop={onDrop}>
      <div className="panel-head">
        <div className="panel-search"><Search /><input placeholder="Filter keys" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
        <div className="panel-tools">
          <span className="badge">rev {snap.revision}</span>
          {keys.length > 0 && <button className="button ghost" onClick={toggleAll}>{reveal.size === keys.length ? <EyeOff /> : <Eye />}{reveal.size === keys.length ? "Hide all" : "Show all"}</button>}
          <button className="button ghost" onClick={() => loadSecrets()}><RefreshCw />Refresh</button>
          {/* Disabled while loading as well as when empty: `snap` still holds
              the environment you just switched away from until the new one
              arrives, and copying those by mistake is how production secrets
              end up pasted somewhere they don't belong. */}
          <button className="button secondary" title="Copy every secret as .env text" onClick={copyAll}
            disabled={contextLoading || loadingSecrets || !Object.keys(snap.values).length}>
            {copiedAll ? <Check /> : <ClipboardList />}Copy all
          </button>
          <button className="button secondary" onClick={() => setModal("import")} disabled={!project}><UploadCloud />Import .env</button>
          <button className="button primary" onClick={() => setModal("secret")} disabled={!project}><Plus />Add secret</button>
        </div>
      </div>
      {dragging && <div className="drop-hint"><UploadCloud />Drop a .env file to import its keys</div>}
      {contextLoading || loadingSecrets ? <Skeleton rows={6} label="Loading secrets" /> : keys.length ? <div className="data-table">
        <div className="thead"><span>Key</span><span>Value</span><span /></div>
        {keys.map((k) => <div className={"trow" + (inlineKey === k ? " editing" : "")} key={k}>
          <code>{k}</code>
          {inlineKey === k ? <div className="inline-edit">
            <input value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus spellCheck={false} autoComplete="off"
              aria-label={`Value for ${k}`} placeholder="secret value"
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); void saveInline(k); }
                else if (e.key === "Escape") cancelInline();
              }} />
            <button className="icon-btn" title="Save (Cmd+Enter)" disabled={draft === (snap.values[k] ?? "")} onClick={() => void saveInline(k)}><Check /></button>
            <button className="icon-btn" title="Discard (Esc)" onClick={cancelInline}><Undo2 /></button>
          </div> : <code className="val">{reveal.has(k) ? snap.values[k] : "•".repeat(12)}</code>}
          <div className="cell-actions">
            <button className="icon-btn" title={reveal.has(k) ? "Hide" : "Reveal"} onClick={() => toggleReveal(k)}>{reveal.has(k) ? <EyeOff /> : <Eye />}</button>
            <button className="icon-btn" title="Copy" onClick={() => copy(k)}>{copied === k ? <Check /> : <Clipboard />}</button>
            {inlineKey !== k && <button className="icon-btn" title="Edit" aria-label={`Edit ${k}`} onClick={() => startInline(k)}><Pencil /></button>}
            <button className="icon-btn danger" title="Delete" onClick={() => removeKey(k)}><Trash2 /></button>
          </div>
        </div>)}
        {project && env && <div className="trow quick-add">
          <input value={quickKey} onChange={(e) => { setQuickKey(e.target.value); setQuickError(""); }} onPaste={quickPaste}
            placeholder="New key, or paste .env lines" spellCheck={false} autoComplete="off" aria-label="New secret key" />
          <input value={quickValue} onChange={(e) => setQuickValue(e.target.value)}
            placeholder="Value" spellCheck={false} autoComplete="off" aria-label="New secret value"
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void quickAdd(); } }} />
          <div className="cell-actions">
            <button className="button secondary" disabled={!quickKey.trim() && !quickValue} onClick={() => void quickAdd()}><Plus />Add</button>
          </div>
        </div>}
        {quickError && <p className="form-error quick-error">{quickError}</p>}
      </div> : <Empty icon={<KeyRound />} title={project ? "No secrets yet" : "No project selected"}
        text={project ? "Add a secret, or drag a .env file anywhere on this panel to import it." : "Choose a project above to view its secrets."} />}
    </section>}

    {page === "projects" && (loadingProjects ? <div className="project-grid">{[0, 1, 2].map((i) => <div key={i} className="project-card skeleton-card"><span className="skeleton" /><span className="skeleton" /></div>)}</div> : <div className="project-grid">
      {projects.map((p) => {
        const deletable = p.OrgID === myOrg;
        return <div key={p.ID} className={"project-card item" + (p.ID === project?.ID ? " active" : "") + (deletable ? " deletable" : "")}>
          {/* Siblings, not nested: a button inside a button is invalid, and
              it folds the delete label into the card's accessible name. */}
          {/* Entering the card opens the project: selection lands on Secrets,
              so the list is a door rather than a second place to manage. */}
          <button type="button" className="project-select" aria-pressed={p.ID === project?.ID} onClick={() => { setProject(p); router.push("/dashboard/secrets"); }}>
            <div className="proj-top"><div className="proj-icon"><Folder /></div>{p.ID === project?.ID && <span className="badge selected">Selected</span>}</div>
            <strong>{p.Name}</strong>
            {p.Description ? <span className="proj-desc">{p.Description}</span> : <small>No description yet</small>}
            <small>{p.Environments} environment{p.Environments === 1 ? "" : "s"}</small>
          </button>
          {deletable && <button type="button" className="icon-btn danger proj-delete" title={`Delete ${p.Name}`} aria-label={`Delete ${p.Name}`} onClick={() => setDeleting(p)}><Trash2 /></button>}
        </div>;
      })}
      {canCreate && <button className="project-card new" onClick={() => setModal("project")}><FolderPlus /><strong>New project</strong></button>}
    </div>)}

    {page === "sharing" && requests.length > 0 && <section className="plain-section">
      <div className="panel-head"><h2>Access requests</h2></div>
      <div className="data-table">
        <div className="thead"><span>Asked by</span><span>For</span><span /></div>
        {requests.map((r) => <RequestRow key={r.id} request={r} decide={decide} />)}
      </div>
    </section>}

    {page === "sharing" && <section className="plain-section">
      {contextLoading || loadingCollaborators ? <Skeleton rows={3} label="Loading collaborators" /> : collaborators.length ? <div className="data-table">
        <div className="thead"><span>Collaborator</span><span>Access</span><span /></div>
        {collaborators.map((c) => <div className="trow" key={c.id}>
          <span>{c.email}</span>
          <span className="perm-cell">
            {PERM_ICON[c.permission]}{c.permission}
            {c.status === "pending"
              ? <span className="badge pending"><Clock />Pending{c.expires_at ? ` · expires ${new Date(c.expires_at).toLocaleDateString()}` : ""}</span>
              : <span className="badge success">Active</span>}
          </span>
          <div className="cell-actions">
            <button className="icon-btn danger" title={c.status === "pending" ? "Cancel invitation" : "Remove access"} onClick={() => revokeCollaborator(c)}><Trash2 /></button>
          </div>
        </div>)}
      </div> : <Empty icon={<UserPlus />} title={project ? "No collaborators yet" : "No project selected"}
        text={!project ? "Choose a project above." : instance ? "People given this project on the Users page appear here." : "Invited people appear here until they accept."} />}
    </section>}

    {page === "activity" && <section className="panel">
      {eventsPending ? <Skeleton rows={6} label="Loading activity" /> : events.length ? <Timeline events={events} />
         : <Empty icon={<Activity />} title="No activity yet" text="Reads, writes, and deletes on your secrets will show up here." />}
    </section>}

    {deleting && <ConfirmDelete title={`Delete ${deleting.Name}`} name={deleting.Name}
      warning="Its environments, secrets, history and collaborator access go with it. This can't be undone."
      close={leave(() => setDeleting(undefined))} onDelete={() => deleteProject(deleting)} />}
    {deletingEnv && <ConfirmDelete title={`Delete ${deletingEnv.Name}`} name={deletingEnv.Name}
      warning="Every secret in this environment, and its history, goes with it. Other environments in the project are untouched."
      close={leave(() => setDeletingEnv(undefined))} onDelete={() => deleteEnvironment(deletingEnv)} />}
    <Palette
      open={paletteOpen}
      onClose={() => setPaletteOpen(false)}
      source={{
        pages: [
          { label: "Overview", path: "/dashboard", keywords: "page home workspace" },
          { label: "Secrets", path: "/dashboard/secrets", keywords: "page keys values env" },
          { label: "Projects", path: "/dashboard/projects", keywords: "page list" },
          { label: "Access", path: "/dashboard/sharing", keywords: "page collaborators members grants invite" },
          { label: "Audit log", path: "/dashboard/activity", keywords: "page audit log events" },
        ],
        projects: projects.map((p) => ({ id: p.ID, name: p.Name })),
        envs: envs.map((e) => ({ id: e.ID, name: e.Name })),
        projectId: project?.ID,
        envId: env?.ID,
        keys: Object.keys(snap.values),
        onGo: (path) => router.push(path),
        // Switching project from the palette enters it, landing on its secrets.
        onProject: (id) => { const p = projects.find((x) => x.ID === id); if (p) { setProject(p); router.push("/dashboard/secrets"); } },
        onEnv: (id) => setEnv(envs.find((e) => e.ID === id)),
        onCreateSecret: () => setModal("secret"),
        onImport: () => setModal("import"),
        onCopyKey: copyKey,
      }}
    />
    {modal === "import" && <ImportDialog projectName={project?.Name || ""} initial={importPrefill}
      close={leave(() => { setImportPrefill(""); setModal(undefined); })} onImport={importValues} />}
    {modal === "secret" && <AddSecretsDialog existing={snap.values} envs={envs.map((e) => ({ id: e.ID, name: e.Name }))} envId={env?.ID}
      close={leave(() => setModal(undefined))} onSave={async (v, ids) => { await saveToEnvs(v, ids); leave(() => setModal(undefined))(); }} />}
    {modal && modal !== "import" && modal !== "secret" && <Dialog type={modal} close={leave(() => setModal(undefined))} submit={(d) => submit(modal, d)} />}
  </main>;
}

// RequestRow is one access request: who asked, for what, and the access to give them.
function RequestRow({ request: r, decide }: { request: AccessRequest; decide: (r: AccessRequest, approve: boolean, permission?: string) => Promise<void> }) {
  const [permission, setPermission] = useState("read");
  const [busy, setBusy] = useState(false);
  const act = async (approve: boolean) => { setBusy(true); await decide(r, approve, permission); setBusy(false); };
  return <div className="trow">
    <span>{r.email}<small className="val"> · {relativeTime(r.created_at)}</small></span>
    <span>{r.project_name}{r.environment_name ? ` · ${r.environment_name}` : ""}</span>
    <div className="cell-actions request-actions">
      <Select ariaLabel="Access to give" value={permission} onChange={setPermission} options={[{ value: "read", label: "Read" }, { value: "write", label: "Write" }, { value: "manage", label: "Manage" }]} />
      <button className="button primary" disabled={busy} onClick={() => act(true)}><Check />Approve</button>
      <button className="button secondary" disabled={busy} onClick={() => act(false)}>Decline</button>
    </div>
  </div>;
}

function Empty({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return <div className="empty"><div className="empty-icon">{icon}</div><strong>{title}</strong><p>{text}</p></div>;
}

// Placeholder rows shaped like the content they stand in for, so the page
// reads as "arriving" rather than stalled, and nothing shifts when it lands.
function Skeleton({ rows, label }: { rows: number; label: string }) {
  return <div className="skeleton-list" role="status" aria-live="polite">
    <span className="sr-only">{label}</span>
    {Array.from({ length: rows }, (_, i) => <div className="skeleton-row" key={i}><span className="skeleton" /><span className="skeleton" /></div>)}
  </div>;
}

function Stat({ icon, label, value, loading }: { icon: React.ReactNode; label: string; value: React.ReactNode; loading: boolean }) {
  return <div className="stat-card"><div className="stat-icon">{icon}</div><span>{label}</span>{loading ? <span className="skeleton stat-skeleton" /> : <strong>{value}</strong>}</div>;
}

function Timeline({ events }: { events: Event[] }) {
  return <div className="timeline">
    {events.map((x, i) => {
      const kind = x.action.includes("delete") ? "delete" : x.action.includes("write") ? "write" : "read";
      const Icon = kind === "delete" ? Trash2 : kind === "write" ? Pencil : Eye;
      return <div className="activity-item" key={i}>
        <div className={"activity-icon " + kind}><Icon /></div>
        <div className="activity-body">
          <strong>{actionLabel(x.action)}</strong>
          <small>{x.actor || "Service token"} · {x.target_type}{x.target_id && <> · <code>{x.target_id.slice(0, 8)}</code></>}</small>
        </div>
        <span className="activity-when">{relativeTime(x.created_at)}</span>
      </div>;
    })}
  </div>;
}

const DIALOG_META: Record<string, { title: string; sub?: string }> = {
  project: { title: "New project" },
  share: { title: "Invite collaborator", sub: "They'll get an email with a link to accept." },
  environment: { title: "New environment", sub: "A separate set of secrets in this project." },
};
function Dialog({ type, close, submit }: { type: "project" | "share" | "environment"; close: () => void; submit: (d: Record<string, string>) => Promise<void> }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Controlled so the glass Select can mirror it into a hidden input, which
  // is what keeps this form readable through FormData.
  const [permission, setPermission] = useState("read");
  const meta = DIALOG_META[type];
  return <div className="dialog-backdrop" onMouseDown={close}>
    <form className="dialog" onMouseDown={(e) => e.stopPropagation()} onSubmit={async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault(); setBusy(true); setError("");
      try { await submit(Object.fromEntries(new FormData(e.currentTarget).entries()) as Record<string, string>); }
      catch (x) { setBusy(false); setError((x as Error).message); }
    }}>
      <header><h2>{meta.title}</h2><button type="button" onClick={close}>×</button></header>
      {meta.sub && <p className="dialog-sub">{meta.sub}</p>}
      {type === "project" && <><Field name="name" label="Project name" placeholder="acme-api" /><label>Description<textarea name="description" placeholder="What is this project for?" /></label></>}
      {type === "environment" && <><Field name="name" label="Name" placeholder="production" /><label className="checkbox-field"><input type="checkbox" name="is_production" /><span><strong>Production environment</strong>Org members lose automatic access — each person needs an explicit grant.</span></label></>}
      {type === "share" && <><Field name="email" label="Email" type="email" placeholder="teammate@company.com" /><div className="field"><span>Permission</span><Select name="permission" ariaLabel="Permission" value={permission} onChange={setPermission} options={[{ value: "read", label: "Read — view and pull" }, { value: "write", label: "Write — push and change" }, { value: "manage", label: "Manage — invite and manage access" }]} /></div></>}
      {error && <p className="form-error">{error}</p>}
      <button className="button primary" disabled={busy}>{busy && <span className="spinner" />}{busy ? "Saving..." : "Save"}</button>
    </form>
  </div>;
}
function ConfirmDelete({ title, name, warning, close, onDelete }: { title: string; name: string; warning: string; close: () => void; onDelete: () => Promise<void> }) {
  const [typed, setTyped] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const confirmed = typed.trim() === name;
  return <div className="dialog-backdrop" onMouseDown={busy ? undefined : close}>
    <form className="dialog" onMouseDown={(e) => e.stopPropagation()} onSubmit={async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (!confirmed) return;
      setBusy(true); setError("");
      try { await onDelete(); } catch (x) { setBusy(false); setError((x as Error).message); }
    }}>
      <header><h2>{title}</h2><button type="button" onClick={close} disabled={busy}>×</button></header>
      <p className="dialog-sub">{warning}</p>
      <label>Type <strong>{name}</strong> to confirm<input autoFocus autoComplete="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} /></label>
      {error && <p className="form-error">{error}</p>}
      <button className="button danger" disabled={!confirmed || busy}>{busy && <span className="spinner" />}{busy ? "Deleting..." : "Delete"}</button>
    </form>
  </div>;
}
function Field({ name, label, type = "text", placeholder, defaultValue, readOnly }: { name: string; label: string; type?: string; placeholder?: string; defaultValue?: string; readOnly?: boolean }) {
  // readOnly rather than disabled: a disabled input is left out of FormData, and
  // the key is exactly what the submit handler needs to know which secret to write.
  return <label>{label}<input required name={name} type={type} placeholder={placeholder} defaultValue={defaultValue} readOnly={readOnly} /></label>;
}

// AddSecretsDialog queues any number of key/value pairs and writes them in one
// save, to every selected environment. Pasting KEY=value lines queues them at
// once; Generate fills an unguessable value.
function AddSecretsDialog({ existing, envs, envId, close, onSave }: {
  existing: Record<string, string>;
  envs: { id: string; name: string }[];
  envId?: string;
  close: () => void;
  onSave: (v: Record<string, string>, envIds: string[]) => Promise<void>;
}) {
  const [pending, setPending] = useState<Record<string, string>>({});
  const [key, setKey] = useState("");
  const [value, setValue] = useState("");
  const [selected, setSelected] = useState<string[] | null>(null);
  const [mode, setMode] = useState<"add" | "import">("add");
  const [fileText, setFileText] = useState("");
  const [fileName, setFileName] = useState("");
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const keyInput = useRef<HTMLInputElement>(null);
  const count = Object.keys(pending).length;
  const typed = key.trim();
  // Nothing picked yet means the current environment: the chips start there.
  const target = selected ?? (envId ? [envId] : []);
  const targetNames = target.map((id) => envs.find((e) => e.id === id)?.name ?? "an environment").join(", ");

  function toggleEnv(id: string) {
    setSelected((prev) => {
      const base = prev ?? (envId ? [envId] : []);
      return base.includes(id) ? base.filter((x) => x !== id) : [...base, id];
    });
  }
  function add() {
    if (!typed) { setError("Enter a key first."); keyInput.current?.focus(); return; }
    setPending((prev) => ({ ...prev, [typed]: value }));
    setKey(""); setValue(""); setError("");
    keyInput.current?.focus();
  }
  // Pasting KEY=value lines queues them instead of dumping text in the field.
  // Values can hold newlines and "=" themselves, so only the key field parses.
  function onKeyPaste(e: ClipboardEvent<HTMLInputElement>) {
    const text = e.clipboardData.getData("text");
    if (!text.includes("=") && !text.includes("\n")) return;
    const found = parseDotenv(text);
    const entries = Object.entries(found);
    if (!entries.length) return;
    e.preventDefault();
    if (entries.length === 1) {
      const [[k, v]] = entries;
      setKey(k); setValue(v); setError("");
    } else {
      setPending((prev) => ({ ...prev, ...found }));
      setKey(""); setValue(""); setError("");
    }
    keyInput.current?.focus();
  }
  function queueFile() {
    const found = parseDotenv(fileText);
    const n = Object.keys(found).length;
    if (!n) { setError("No valid KEY=VALUE lines found."); return; }
    setPending((prev) => ({ ...prev, ...found }));
    setFileText(""); setFileName(""); setError("");
    setMode("add");
    keyInput.current?.focus();
  }
  async function readDroppedFile(file?: File | null) { if (!file) return; setFileName(file.name); setFileText(await file.text()); }
  function remove(k: string) { setPending((prev) => { const next = { ...prev }; delete next[k]; return next; }); }
  function edit(k: string) { setKey(k); setValue(pending[k]); remove(k); keyInput.current?.focus(); }
  function tryClose() {
    if (busy) return;
    if ((count || typed) && !window.confirm("Discard the secrets you haven't saved?")) return;
    close();
  }
  async function save() {
    // A pair still in the fields counts too, so nothing typed is lost by skipping Add.
    const values = typed ? { ...pending, [typed]: value } : pending;
    if (!Object.keys(values).length) { setError("Add at least one secret."); return; }
    if (!target.length) { setError("Select at least one environment."); return; }
    setBusy(true); setError("");
    try { await onSave(values, target); } catch (x) { setBusy(false); setError((x as Error).message); }
  }
  const total = count + (typed && !(typed in pending) ? 1 : 0);

  return <div className="dialog-backdrop" onMouseDown={tryClose}>
    <form className="dialog" onMouseDown={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); add(); }}>
      <header><h2>Add secrets</h2><button type="button" onClick={tryClose}>×</button></header>
      <p className="dialog-sub">Add as many as you like, then save them together{targetNames ? ` to ${targetNames}` : ""}. Paste KEY=value lines to queue them at once.</p>
      {envs.length > 1 && <div className="field">
        <span>Environments</span>
        <div className="env-chips">
          {envs.map((e) => <button key={e.id} type="button" className={"badge" + (target.includes(e.id) ? " selected" : "")}
            aria-pressed={target.includes(e.id)} title={target.includes(e.id) ? `Saving to ${e.name}` : `Also save to ${e.name}`} onClick={() => toggleEnv(e.id)}>{e.name}</button>)}
        </div>
      </div>}
      {mode === "import" ? <>
        <label className={"dropzone" + (dragging ? " dragging" : "")}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); void readDroppedFile(e.dataTransfer.files?.[0]); }}>
          <UploadCloud />
          <strong>{fileName || "Drop a .env file or click to choose"}</strong>
          <small>KEY=VALUE lines · comments and quotes supported</small>
          <input type="file" accept=".env,text/plain" hidden onChange={(e) => void readDroppedFile(e.target.files?.[0])} />
        </label>
        <label>Or paste contents<textarea value={fileText} onChange={(e) => setFileText(e.target.value)} placeholder={"API_KEY=sk_live_...\nDATABASE_URL=postgres://..."} /></label>
        {error && <p className="form-error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="button ghost" onClick={() => { setMode("add"); setError(""); }}>Back</button>
          <button type="button" className="button secondary" onClick={queueFile}><Plus />Queue</button>
        </div>
      </> : <>
        <label>Key<input ref={keyInput} autoFocus autoComplete="off" spellCheck={false} value={key}
          onChange={(e) => setKey(e.target.value)} onPaste={onKeyPaste} placeholder="API_KEY" /></label>
        <div className="field">
          <span className="field-label">Value<button type="button" className="field-action" title="Fill a random 32-character value" onClick={() => setValue(generateSecret())}>Generate</button></span>
          <textarea value={value} onChange={(e) => setValue(e.target.value)} placeholder="secret value"
            onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); add(); } }} />
        </div>
        {typed && typed in pending && <p className="dialog-sub">Already queued; saving updates it.</p>}
        {typed && !(typed in pending) && typed in existing && <p className="dialog-sub">{typed} already exists; saving replaces its value.</p>}
        <div className="dialog-actions">
          <button type="button" className="button ghost" onClick={() => setMode("import")}><UploadCloud />Import .env</button>
          <button type="submit" className="button secondary"><Plus />Add</button>
        </div>
      </>}
      {count > 0 && <ul className="pending-secrets">
        {Object.entries(pending).map(([k, v]) => <li key={k}>
          <button type="button" className="pending-key" title="Edit" onClick={() => edit(k)}>{k}</button>
          <span className="pending-value">{v ? "•".repeat(Math.min(v.length, 12)) : "empty"}</span>
          {k in existing && <span className="badge pending">replaces</span>}
          <button type="button" className="icon-btn danger" title={`Remove ${k}`} onClick={() => remove(k)}><Trash2 /></button>
        </li>)}
      </ul>}
      {mode === "add" && error && <p className="form-error">{error}</p>}
      <button type="button" className="button primary" disabled={busy || !total} onClick={() => void save()}>
        {busy && <span className="spinner" />}{busy ? "Saving..." : total ? `Save ${total} secret${total > 1 ? "s" : ""}` : "Save"}
      </button>
    </form>
  </div>;
}

function ImportDialog({ projectName, close, onImport, initial = "" }: { projectName: string; close: () => void; onImport: (v: Record<string, string>) => Promise<void>; initial?: string }) {
  const [text, setText] = useState(initial);
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  async function readDroppedFile(file?: File | null) { if (!file) return; setFileName(file.name); setText(await file.text()); }
  const parsed = parseDotenv(text);
  const count = Object.keys(parsed).length;
  return <div className="dialog-backdrop" onMouseDown={close}>
    <form className="dialog" onMouseDown={(e) => e.stopPropagation()} onSubmit={async (e) => {
      e.preventDefault();
      if (!count) { setError("No valid KEY=VALUE lines found."); return; }
      setBusy(true); setError("");
      try { await onImport(parsed); close(); } catch (x) { setBusy(false); setError((x as Error).message); }
    }}>
      <header><h2>Import .env</h2><button type="button" onClick={close}>×</button></header>
      <p className="dialog-sub">Parsed keys are merged into {projectName || "the selected project"}; existing keys with the same name are overwritten.</p>
      <label className={"dropzone" + (dragging ? " dragging" : "")}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); void readDroppedFile(e.dataTransfer.files?.[0]); }}>
        <UploadCloud />
        <strong>{fileName || "Drop a .env file or click to choose"}</strong>
        <small>KEY=VALUE lines · comments and quotes supported</small>
        <input type="file" accept=".env,text/plain" hidden onChange={(e) => void readDroppedFile(e.target.files?.[0])} />
      </label>
      <label>Or paste contents<textarea value={text} onChange={(e) => setText(e.target.value)} placeholder={"API_KEY=sk_live_...\nDATABASE_URL=postgres://..."} /></label>
      {error && <p className="form-error">{error}</p>}
      <button className="button primary" disabled={busy}>{busy && <span className="spinner" />}{busy ? "Importing..." : count ? `Import ${count} secret${count > 1 ? "s" : ""}` : "Import"}</button>
    </form>
  </div>;
}
