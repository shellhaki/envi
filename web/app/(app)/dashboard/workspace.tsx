"use client";
import { navigateWorkspace } from "@/lib/workspace-navigation";
import { ProjectNavigation, ProjectSwitcher } from "@/components/project-navigation";
import { useConfirmation } from "@/components/confirmation";
import AccessExpiry, { AccessSwitch, accessMinutes } from "@/components/access-expiry";
import NavIndicator from "@/components/nav-indicator";
import { Skeleton } from "./resource";
import RefreshButton from "@/components/refresh-button";
import { Server, Activity, ArrowRight, CreditCard, ArrowUpDown, Bot, Check, ChevronDown, ChevronsLeft, ChevronsRight, Clipboard, ClipboardList, Eye, EyeOff, Folder, LayoutGrid, List, Home, KeyRound, Layers, Pencil, Plus, RefreshCw, RotateCw, ScrollText, Search, Settings, Shield, Trash2, Undo2, Upload, UploadCloud, UserPlus, Users, X } from "lucide-react";
import ProfileMenu from "@/components/profile-menu";
import { ClipboardEvent, FormEvent, Fragment, memo, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import PeopleSearch from "./people-search";
import SecretTools from "./secret-tools";
import Palette, { type PaletteSource } from "./palette";
import { AccessMatrix } from "./agents/presence";
import Overview from "./overview";
import LocalProjectPanel from "./local-project";
import Select from "@/components/select";
import Toast, { useNotify } from "@/components/toast";
import { leave } from "@/lib/sheet";
import { shouldOpenPalette } from "@/lib/shortcuts";
import { canRotate } from "@/lib/rotation";
import schedule from "./rotation.module.css";
import { filterKeys, formatDotenv, generateSecret, parseDotenv, putSecrets, relativeTime } from "@/lib/utils";

type Project = { ID: string; OrgID: string; Name: string; Description: string; Kind?: string; HasFileKey?: boolean; Environments: number };
type Env = { ID: string; Name: string; Production: boolean };
type Snap = { values: Record<string, string>; revision: number };
type Event = { action: string; target_type: string; target_id: string; actor: string; created_at: string; project_id?: string | null; project_name?: string | null; environment_name?: string | null; metadata?: unknown };
type AccessRequest = { id: string; project_id: string; project_name: string; environment_id: string; environment_name: string; email: string; created_at: string };
type Collaborator = {
  id: string; email: string; permission: string; environment_id?: string;
  status: "active" | "pending" | "disabled" | "expired"; expires_at?: string;
  access_minutes?: number; can_edit_access?: boolean;
};
type Page = "rotation" | "overview" | "secrets" | "projects" | "sharing" | "activity" | "audit" | "insights" | "settings";
type Rotation = { enabled: boolean; interval_days: number; rotated_at?: string };

const PERM_ICON: Record<string, React.ReactNode> = { read: <Eye />, write: <Pencil />, manage: <Shield /> };

import { api } from "@/lib/api";
import { list as checkedList, useResource } from "./resource";

const TITLES: Record<Page, string> = { rotation: "Rotation", overview: "Overview", secrets: "Secrets", projects: "Projects", sharing: "Access", activity: "Audit log", audit: "Audit logs", insights: "Insights", settings: "Settings" };
const SUBTITLES: Record<Page, string> = {
  overview: "Your workspace at a glance.",
  secrets: "Manage keys and values for the selected environment.",
  projects: "Pick a project to open its secrets.",
  sharing: "Who can open this project.",
  activity: "Every read and change in this project.",
  audit: "Every read and change across the workspace, with its project.",
  rotation: "Manage scheduled value changes for this environment.",
  insights: "Secret health across your projects. Free on every plan.",
  settings: "Rename this project, manage its environments, or delete it.",

};
function actionLabel(a: string) {
  const m: Record<string, string> = { "secret.read": "Read secrets", "secret.write": "Updated secrets", "secret.delete": "Deleted a secret", "file_key.create": "Created .env encryption key", "file_key.read": "Fetched .env encryption key" };
  return m[a] || a.replace(/[._]/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

// The dashboard pages are thin routes; Workspace lives in the layout and reads
// the path, so switching pages keeps every loaded list instead of refetching
// the project -> environment -> secrets waterfall from scratch.
const PAGES: Record<string, Page> = { "/dashboard/rotation": "rotation", "/dashboard": "overview", "/dashboard/secrets": "secrets", "/dashboard/projects": "projects", "/dashboard/sharing": "sharing", "/dashboard/activity": "activity", "/dashboard/audit": "audit", "/dashboard/insights": "insights", "/dashboard/settings": "settings" };
// Tabs inside one project: secrets, who can open them, what changed, health,
// and where they sync. Overview and Projects stay outside any one project.
const PROJECT_TABS: { page: Page; path: string; label: string }[] = [
  { page: "secrets", path: "/dashboard/secrets", label: "Secrets" },
  { page: "rotation", path: "/dashboard/rotation", label: "Rotation" },
  { page: "sharing", path: "/dashboard/sharing", label: "Access" },
  { page: "activity", path: "/dashboard/activity", label: "Audit log" },
  { page: "insights", path: "/dashboard/insights", label: "Insights" },
  { page: "settings", path: "/dashboard/settings", label: "Settings" },

];

const PALETTE_PAGES: PaletteSource["pages"] = [
  { label: "Overview", path: "/dashboard", keywords: "page home workspace" },
  { label: "Projects", path: "/dashboard/projects", keywords: "page list open project" },
  { label: "Agents", path: "/dashboard/agents?scope=workspace", keywords: "mcp identities roles approvals workspace" },
  { label: "Audit logs", path: "/dashboard/audit", keywords: "page audit log events workspace" },
  { label: "Settings", path: "/settings", keywords: "account security api keys appearance" },
  { label: "Integrations", path: "/dashboard/integrations", keywords: "page workers sync vercel" },
];

// instance is a self-hosted server with password sign-in, where only the admin creates projects
// and people get access from the Users page rather than by email.
// Defer state updates beyond the effect without waiting a display frame.
function scheduleLoad(load: () => void) {
  let active = true;
  queueMicrotask(() => { if (active) load(); });
  return () => { active = false; };
}

export default function Workspace({ billing, myOrg, name, email, initials, instance = false, admin = false, staging = false, navigation, children }: {
  myOrg: string;
  name: string;
  staging?: boolean;
  instance?: boolean;
  billing?: boolean;
  admin?: boolean;
  email: string;
  initials: string;
  navigation: React.ReactNode;
  children: React.ReactNode;
}) {
  const canCreate = !instance || admin;
  const path = usePathname().replace(/\/$/, "");
  const page = PAGES[path] ?? "overview";
  // Pages with their own route render themselves; this component must not
  // also draw the overview under them, which is what the fallback above would
  // otherwise do for any path it does not know.
  const ownRoute = path === "/dashboard/self-host" || path === "/dashboard/agents" || path === "/dashboard/billing" || path === "/dashboard/users" || path === "/dashboard/integrations";
  const [projects, setProjects] = useState<Project[]>([]);
  const params = useSearchParams();
  const projectScopedAgents = path === "/dashboard/agents" && params.get("scope") === "project";
  const [lastProject, setProject] = useState<Project>();
  const requestedProject = params.get("project");
  const project = requestedProject ? projects.find(p => p.ID === requestedProject) : lastProject;
  // A project has many environments — dev, prod, whatever you name them — each
  // holding its own secrets. The default is simply the first one created,
  // which is the order the API returns them in.
  const [envs, setEnvs] = useState<Env[]>([]);
  const [env, setEnv] = useState<Env>();
  const [snap, setSnap] = useState<Snap>({ values: {}, revision: 0 });
  const [events, setEvents] = useState<Event[]>([]);
  // Overview-only data: org-wide recent activity, and secret totals counted
  // from each project's key names (never values).

  const [collaborators, setCollaborators] = useState<Collaborator[]>([]);
  const [editingAccess, setEditingAccess] = useState<{ projectId: string; member: Collaborator }>();
  // Open access requests on every project you manage, not only the selected one.
  const [requests, setRequests] = useState<AccessRequest[]>([]);
  const [error, setError] = useState("");
  const ask = useConfirmation();
  const notify = useNotify();
  const [query, setQuery] = useState("");
  // Overview library: finding a project by name.
  const [projectQuery, setProjectQuery] = useState("");
  const [listView, setListView] = useState(false);
  // Secrets table: sort order, the Add secrets menu, and per-secret rotation.
  const [sort, setSort] = useState<"az" | "za">("az");
  // Secrets table renders in pages: a large environment must not mount
  // thousands of rows just to show the first screenful.
  const [visibleSecrets, setVisibleSecrets] = useState(100);
  const [addMenu, setAddMenu] = useState(false);
  const addMenuRef = useRef<HTMLDivElement>(null);
  const addMenuTriggerRef = useRef<HTMLButtonElement>(null);
  // Add secrets menu, mirroring Select: focus the first item on open, arrows/
  // Home/End move between items, Escape closes and returns focus to the
  // trigger, and Tab / outside pointerdown close without stealing focus.
  useEffect(() => {
    if (!addMenu) return;
    addMenuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
  }, [addMenu]);
  useEffect(() => {
    if (!addMenu) return;
    function onPointerDown(e: PointerEvent) {
      if (!addMenuRef.current?.contains(e.target as Node)) setAddMenu(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setAddMenu(false); addMenuTriggerRef.current?.focus(); return; }
      if (e.key === "Tab") { setAddMenu(false); return; }
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
      const items = Array.from(addMenuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
      if (!items.length) return;
      e.preventDefault();
      const i = items.indexOf(document.activeElement as HTMLButtonElement);
      const next = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1
        : e.key === "ArrowDown" ? (i < 0 ? 0 : (i + 1) % items.length)
        : (i < 0 ? items.length - 1 : (i - 1 + items.length) % items.length);
      items[next]?.focus();
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey, { capture: true });
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey, { capture: true });
    };
  }, [addMenu]);
  function closeAddMenu(refocus = false) {
    setAddMenu(false);
    if (refocus) addMenuTriggerRef.current?.focus();
  }
  const [rotations, setRotations] = useState<Record<string, Rotation>>({});
  // Rotation fetches that failed, kept apart from "rotation off" so Insights
  // never undercounts a failed fetch as a secret with rotation off.
  const [rotationFailed, setRotationFailed] = useState<string[]>([]);
  const [rotationReload, setRotationReload] = useState(0);
  const [rotationBusy, setRotationBusy] = useState(new Set<string>());
  const [reveal, setReveal] = useState(new Set<string>());
  const [copied, setCopied] = useState("");
  const [copiedAll, setCopiedAll] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [modal, setModal] = useState<"project" | "secret" | "share" | "import" | "environment">();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const router = useRouter();
  // Inline editing: the row being changed and its draft. Saving writes a new
  // version; Undo (or Escape) drops the draft. Cmd/Ctrl+Enter saves.
  const [inlineKey, setInlineKey] = useState<string>();
  const [draft, setDraft] = useState("");
  const [quickKey, setQuickKey] = useState("");
  const [quickValue, setQuickValue] = useState("");
  const [quickError, setQuickError] = useState("");
  const [quickSaving, setQuickSaving] = useState(false);
  const [importPrefill, setImportPrefill] = useState("");
  const [deletingEnv, setDeletingEnv] = useState<Env>();
  const [deleting, setDeleting] = useState<Project>();
  // Cmd/Ctrl+K opens the palette from anywhere readable; typing stays typing.
  // It must not stack the palette over a modal that already owns focus.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (modal || deleting || deletingEnv || paletteOpen || document.querySelector("dialog[open]")) return;
      if (shouldOpenPalette(e)) { e.preventDefault(); setPaletteOpen(true); }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modal, deleting, deletingEnv, paletteOpen]);
  // Only projects in the viewer's own org offer delete; the server enforces
  // owner/admin regardless, this just avoids a button that can only fail.
  // Every list starts in flight rather than empty. Without this, the first
  // paint renders "No projects yet" against state that simply hasn't been
  // fetched, which reads as a bug rather than as loading.
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [loadingEnv, setLoadingEnv] = useState(true);
  const [loadingSecrets, setLoadingSecrets] = useState(true);
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [loadingCollaborators, setLoadingCollaborators] = useState(true);
  // Per-section load failures, so a failed fetch shows an error + Retry in
  // place instead of falling through to a false "nothing here yet" empty
  // state (the global toast alone does not say that in the panel).
  const [projectsError, setProjectsError] = useState("");
  const [secretsError, setSecretsError] = useState("");
  const [collaboratorsError, setCollaboratorsError] = useState("");
  const [eventsError, setEventsError] = useState("");
  const [loadingRotations, setLoadingRotations] = useState(false);
  // Environment fetch failure, so the context bar can offer a Retry instead
  // of a false "No environments yet" when the load actually failed.
  const [envError, setEnvError] = useState("");
  const [requestsError, setRequestsError] = useState("");

  // Request-sequence guards: refs mirroring the selected project/environment
  // plus a per-loader counter. A fetch that resolves after the user switched
  // context must not overwrite the new context's state — e.g. the previous
  // environment's secrets sitting copyable under the new env's name.
  const projectRef = useRef<Project | undefined>(undefined);
  const envRef = useRef<Env | undefined>(undefined);
  useEffect(() => { projectRef.current = project; }, [project]);
  useEffect(() => { envRef.current = env; }, [env]);
  // Latest-value mirrors for the stable row callbacks below: reading through
  // refs keeps a callback (and every memoized row taking it) from changing
  // identity whenever unrelated state moves.
  const snapRef = useRef(snap);
  useEffect(() => { snapRef.current = snap; }, [snap]);
  const rotationsRef = useRef(rotations);
  useEffect(() => { rotationsRef.current = rotations; }, [rotations]);
  const rotationFailedRef = useRef(rotationFailed);
  useEffect(() => { rotationFailedRef.current = rotationFailed; }, [rotationFailed]);
  const rotationBusyRef = useRef<Set<string>>(new Set());
  const draftRef = useRef(draft);
  useEffect(() => { draftRef.current = draft; }, [draft]);
  const inlineKeyRef = useRef(inlineKey);
  useEffect(() => { inlineKeyRef.current = inlineKey; }, [inlineKey]);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copiedAllTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savingInlineRef = useRef(false);
  const quickSavingRef = useRef(false);
  const projectsSeqRef = useRef(0);
  const envSeqRef = useRef(0);
  const secretsSeqRef = useRef(0);
  const eventsSeqRef = useRef(0);
  const collaboratorsSeqRef = useRef(0);
  const requestsSeqRef = useRef(0);
  const rotationsSeqRef = useRef(0);
  const envProjectRef = useRef<string | undefined>(undefined);
  const rotationCacheRef = useRef(new Map<string, Rotation>());
  const isCurrentContext = useCallback((envId?: string, projectId?: string) => {
    if (envId !== undefined && envRef.current?.ID !== envId) return false;
    if (projectId !== undefined && projectRef.current?.ID !== projectId) return false;
    return true;
  }, []);

  const loadProjects = useCallback(() => {

    const seq = ++projectsSeqRef.current;
    setLoadingProjects(true);
    return api<Project[]>("/projects").then((x) => {
      if (seq !== projectsSeqRef.current) return;
      setProjectsError("");
      const list = checkedList(x);
      if (list.some(p => !p?.ID || !p.Name)) throw new Error("Invalid project details.");
      setProjects(list);
      let requested = new URLSearchParams(window.location.search).get("project");
      try { requested ||= localStorage.getItem("envi.project"); } catch { /* Storage disabled */ }
      setProject((p) => list.find(i=>i.ID===requested) || list.find((i) => i.ID === p?.ID) || list[0]);
      // Nothing to select means the env/secret fetches below never run, so
      // release their spinners here or they would hang forever.
      if (!list.length) { setLoadingEnv(false); setLoadingSecrets(false); }
    }).catch((e) => {
      if (seq !== projectsSeqRef.current) return;
      setProjectsError(e.message); setLoadingEnv(false); setLoadingSecrets(false);
    }).finally(() => { if (seq === projectsSeqRef.current) setLoadingProjects(false); });
  }, [setProject, setProjects]);
  useEffect(() => {
    return scheduleLoad(() => void loadProjects());
  }, [loadProjects]);

  // Resolve the project's single environment, provisioning one on the fly if the
  // project has none. New envs are non-production so access is never denied.
  const needsEnvironment = !ownRoute && page !== "overview" && page !== "projects" && page !== "audit";
  const loadEnv = useCallback(() => {
    if (!needsEnvironment) return Promise.resolve();
    if (!project) {
      envSeqRef.current++;
      envProjectRef.current = undefined;
      setEnv(undefined); setEnvs([]); setSnap({ values: {}, revision: 0 }); setEnvError(""); setLoadingEnv(false);
      return Promise.resolve();
    }
    const pid = project.ID;
    const seq = ++envSeqRef.current;
    const isCurrent = () => seq === envSeqRef.current && isCurrentContext(undefined, pid);
    // A different project starts blank: the previous project's env/snapshot
    // must not sit under the new name while this load is in flight (or fail).
    if (envProjectRef.current !== pid) {
      envProjectRef.current = pid;
      setEnvs([]); setEnv(undefined); setSnap({ values: {}, revision: 0 }); setSecretsError(""); setEnvError("");
    }
    setLoadingEnv(true);
    setEnvError("");
    return api<Env[]>(`/projects/${pid}/environments`).then(async (x) => {
      if (!isCurrent()) return;
      let list = checkedList(x);
      if (!list.length) {
        // A read-only collaborator may not create one. That is not an error to
        // show them — the project simply has nothing in it yet.
        const created = await api<Env>(`/projects/${pid}/environments`, { method: "POST", body: JSON.stringify({ name: "default", is_production: false }) })
          .catch((err: Error & { status?: number }) => { if (err.status === 403) return undefined; throw err; });
        list = created ? [created] : [];
      }
      if (!isCurrent()) return;
      setEnvError("");
      setEnvs(list);
      const params = new URLSearchParams(window.location.search);
      const requested = params.get("project") === pid ? params.get("environment") : null;
      setEnv((current) => {
        const next = list.find(i => i.ID === requested) || list.find(i => i.ID === current?.ID) || list[0];
        // A concurrent snapshot read already covers an unchanged selection.
        return current && next && current.ID === next.ID && current.Name === next.Name &&
          current.Production === next.Production ? current : next;
      });
    }).catch((e) => {
      if (!isCurrent()) return;
      // A failed env load is not "no environments": clear the stale selection
      // and surface the error + Retry in the context bar.
      setEnvError(e.message);
      setEnvs([]); setEnv(undefined); setSnap({ values: {}, revision: 0 });
    }).finally(() => { if (isCurrent()) setLoadingEnv(false); });
  }, [project, isCurrentContext, needsEnvironment]);
  useEffect(() => {
    return scheduleLoad(() => void loadEnv());
  }, [loadEnv]);

  const needsSnapshot = page === "rotation" || page === "secrets" || page === "insights";
  const loadSecrets = useCallback(() => {
    if (!needsSnapshot) return;
    if (!env) {
      secretsSeqRef.current++;
      setSnap({ values: {}, revision: 0 }); setSecretsError(""); setLoadingSecrets(false); return;
    }
    const envId = env.ID;
    const projectId = projectRef.current?.ID;
    const seq = ++secretsSeqRef.current;
    const isCurrent = () => seq === secretsSeqRef.current && isCurrentContext(envId, projectId);
    setLoadingSecrets(true);
    // Clear the previous environment's snapshot up front: the loader covers
    // the load, and a failure must never leave the old env's keys (or a
    // copyable "all") sitting under the new env's name.
    setSnap({ values: {}, revision: 0 });
    setSecretsError("");
    api<Snap>(`/environments/${envId}/secrets/snapshot`).then((x) => {
        if (!isCurrent()) return;
        if (!x?.values || typeof x.values !== "object" || Array.isArray(x.values) || typeof x.revision !== "number") throw new Error("Invalid secrets snapshot.");
        setSecretsError(""); setSnap(x);
      })
      .catch((e) => { if (!isCurrent()) return; setSecretsError(e.message); })
      .finally(() => { if (isCurrent()) setLoadingSecrets(false); });
  }, [env, isCurrentContext, needsSnapshot]);
  useEffect(() => {
    return scheduleLoad(() => loadSecrets());
  }, [loadSecrets]);
  // Revealed keys are tracked by name, so they have to be forgotten when the
  // environment changes: revealing DATABASE_URL in dev must not silently
  // un-mask the production one the moment you switch to it.
  const contextKey = (project?.ID ?? "") + "\0" + (env?.ID ?? "");
  const [seenContext, setSeenContext] = useState(contextKey);
  const [seenProjectId, setSeenProjectId] = useState(project?.ID);
  if (seenContext !== contextKey || seenProjectId !== project?.ID) {
    const projectChanged = seenProjectId !== project?.ID;
    setSeenContext(contextKey);
    setSeenProjectId(project?.ID);
    setReveal(new Set());
    setSnap({ values: {}, revision: 0 });
    setLoadingSecrets(Boolean(env));
    setQuery("");
    // Drafts and copied flags are keyed by name only, so they would otherwise
    // survive into the new environment and save/copy under its name.
    setInlineKey(undefined); setDraft("");
    setQuickKey(""); setQuickValue(""); setQuickError("");
    setCopied(""); setCopiedAll(false);
    setRotations({}); setRotationFailed([]);
    setVisibleSecrets(100);
    if (projectChanged) {
      setLoadingEnv(Boolean(project)); setEnvs([]); setEnv(undefined); setSnap({ values: {}, revision: 0 }); setEnvError(""); setSecretsError("");
    }
  }

  // A new version can change eligibility even if the names are unchanged.
  // Read one batch per revision and preserve any newer local policy writes.
  const rotationNamesKey = useMemo(() => Object.keys(snap.values).sort().join("\0"), [snap.values]);
  useEffect(() => {
    const seq = ++rotationsSeqRef.current;
    const envId = env?.ID;
    const projectId = project?.ID;
    let live = true;
    const controller = new AbortController();
    const isCurrent = () => live && seq === rotationsSeqRef.current && isCurrentContext(envId, projectId);
    const run = () => {
      if (!envId || (page !== "rotation" && page !== "secrets" && page !== "insights")) {
        if (seq === rotationsSeqRef.current) { setLoadingRotations(false); setRotationFailed([]); setRotations({}); }
        return;
      }
      const names = rotationNamesKey ? rotationNamesKey.split("\0") : [];
      const prefix = envId + "\0";
      const nameSet = new Set(names);
      rotationCacheRef.current.clear();
      const applyFromCache = (failed: string[]) => {
        const failedNames = new Set(failed);
        const next: Record<string, Rotation> = Object.create(null);
        for (const k of names) { const r = rotationCacheRef.current.get(prefix + k); if (r) next[k] = r; }
        setRotations(next);
        setRotationFailed(names.filter((k) => failedNames.has(k)));
        setLoadingRotations(false);
      };
      if (!names.length) { if (isCurrent()) applyFromCache([]); return; }
      setLoadingRotations(true);
      api<(Rotation & { name: string })[]>(`/environments/${envId}/rotations`, { signal: controller.signal })
        .then((rows) => {
          if (!isCurrent()) return;
          for (const { name, ...policy } of rows) {
            if (nameSet.has(name) && !rotationCacheRef.current.has(prefix + name)) rotationCacheRef.current.set(prefix + name, policy);
          }
          applyFromCache(names.filter(k => !rotationCacheRef.current.has(prefix + k)));
        })
        .catch(() => { if (isCurrent()) applyFromCache(names); });
    };
    const raf = requestAnimationFrame(run);
    return () => { live = false; cancelAnimationFrame(raf); controller.abort(); };
  }, [env?.ID, project?.ID, rotationNamesKey, snap.revision, page, rotationReload, isCurrentContext]);

  const markRotationBusy = useCallback((k: string, on: boolean) => {
    if (on) rotationBusyRef.current.add(k); else rotationBusyRef.current.delete(k);
    setRotationBusy((prev) => { const n = new Set(prev); if (on) n.add(k); else n.delete(k); return n; });
  }, []);
  // Flipping the switch keeps the current interval (30 days unless set).
  // The flip is optimistic: the knob moves on the click, and a failed PUT
  // rolls the cached schedule (and the switch) back to the pre-click value.
  const toggleRotation = useCallback(async (k: string, days?: number) => {
    const envObj = envRef.current;
    if (!envObj || rotationBusyRef.current.has(k)) return;
    // Unknown is not off: while this key's schedule is loading or its fetch
    // failed, there is no current value to flip, so PUTting a guessed 30-day
    // interval would silently overwrite the real one. A key whose schedule
    // has landed can flip while other keys are still fetching.
    const current = rotationsRef.current[k];
    if (!current || rotationFailedRef.current.includes(k)) return;
    const envId = envObj.ID;
    const projectId = projectRef.current?.ID;
    if (!current.enabled && !await ask({
      title: `Enable rotation for ${k}?`,
      description: `Envi will replace this value every ${current.interval_days} days in ${envObj.Name}. Only enable this for secrets you manage. External providers will keep the old value.`,
      action: "Enable rotation", tone: "warning",
    })) return;
    if (!isCurrentContext(envId, projectId) || rotationBusyRef.current.has(k)) return;
    const optimistic: Rotation = { ...current, enabled: days !== undefined || !current.enabled, interval_days: days ?? current.interval_days };
    rotationCacheRef.current.set(envId + "\0" + k, optimistic);
    setRotations((prev) => ({ ...prev, [k]: optimistic }));
    markRotationBusy(k, true);
    try {
      const next = await api<Rotation>(`/environments/${envId}/secrets/${encodeURIComponent(k)}/rotation`,
        { method: "PUT", body: JSON.stringify({ enabled: optimistic.enabled, interval_days: optimistic.interval_days }) });
      rotationCacheRef.current.set(envId + "\0" + k, next);
      if (!isCurrentContext(envId, projectId)) return;
      setRotations((prev) => ({ ...prev, [k]: next }));
      setRotationFailed((prev) => prev.filter((f) => f !== k));
      notify(next.enabled ? `Rotation on for ${k}, every ${next.interval_days} days.` : `Rotation off for ${k}.`);
    } catch (e) {
      rotationCacheRef.current.set(envId + "\0" + k, current);
      if (!isCurrentContext(envId, projectId)) return;
      setRotations((prev) => ({ ...prev, [k]: current }));
      setError((e as Error).message);
    } finally { markRotationBusy(k, false); }
  }, [ask, isCurrentContext, markRotationBusy, notify, setError]);
  const rotateNow = useCallback(async (k: string) => {
    const envObj = envRef.current;
    if (!envObj || rotationBusyRef.current.has(k)) return;
    if (!await ask({
      title: `Rotate ${k}?`,
      description: `A new random value will replace this secret in ${envObj.Name}. Services using the old value may need updating.`,
      action: "Rotate secret", tone: "warning",
    }) || envRef.current?.ID !== envObj.ID) return;
    const envId = envObj.ID;
    const projectId = projectRef.current?.ID;
    markRotationBusy(k, true);
    try {
      const x = await api<{ revision: number }>(`/environments/${envId}/secrets/${encodeURIComponent(k)}/rotate`, { method: "POST", body: JSON.stringify({}) });
      if (!isCurrentContext(envId, projectId)) return;
      const fresh = await api<Snap>(`/environments/${envId}/secrets/snapshot`);
      if (!isCurrentContext(envId, projectId)) return;
      setSnap({ values: fresh?.values ?? {}, revision: x.revision });
      notify(`Rotated ${k}.`);
    } catch (e) { if (isCurrentContext(envId, projectId)) setError((e as Error).message); } finally { markRotationBusy(k, false); }
  }, [ask, isCurrentContext, markRotationBusy, notify, setError]);

  const loadEvents = useCallback(() => {
    const url = page === "audit" ? myOrg && `/orgs/${myOrg}/audit-events?limit=100` : project && `/projects/${project.ID}/audit-events`;
    if (!url) { eventsSeqRef.current++; setEvents([]); setLoadingEvents(false); return; }
    const seq = ++eventsSeqRef.current;
    const isCurrent = () => seq === eventsSeqRef.current;
    setLoadingEvents(true);
    api<Event[]>(url).then((x) => {
        if (!isCurrent()) return;
        const list = checkedList(x).slice(0, 100);
        // Label project events so another project's never show under this one.
        setEventsError(""); setEvents(page === "audit" || !project ? list : list.map((e) => ({ ...e, project_id: project.ID, project_name: project.Name })));
      })
      .catch((e) => { if (!isCurrent()) return; setEventsError(e.message); })
      .finally(() => { if (isCurrent()) setLoadingEvents(false); });
  }, [myOrg, page, project]);
  useEffect(() => {
    if (page !== "activity" && page !== "audit" && page !== "insights") return;
    return scheduleLoad(() => loadEvents());
  }, [page, loadEvents]);

  const loadCollaborators = useCallback(() => {
    if (!project) { collaboratorsSeqRef.current++; setCollaborators([]); setLoadingCollaborators(false); return; }
    const pid = project.ID;
    const seq = ++collaboratorsSeqRef.current;
    const isCurrent = () => seq === collaboratorsSeqRef.current && isCurrentContext(undefined, pid);
    setLoadingCollaborators(true);
    api<Collaborator[]>(`/projects/${pid}/collaborators`).then((x) => {
        if (!isCurrent()) return;
        setCollaboratorsError(""); setCollaborators(checkedList(x));
      })
      .catch((e) => { if (!isCurrent()) return; setCollaboratorsError(e.message); })
      .finally(() => { if (isCurrent()) setLoadingCollaborators(false); });
  }, [project, isCurrentContext]);

  const loadRequests = useCallback(() => {
    const seq = ++requestsSeqRef.current;
    setRequestsError("");
    return api<AccessRequest[]>("/access-requests").then((x) => {
        if (seq !== requestsSeqRef.current) return;
        setRequestsError(""); setRequests(checkedList(x));
      })
      .catch((e) => {
        if (seq !== requestsSeqRef.current) return;
        setRequestsError(e.message);
      });
  }, []);
  useEffect(() => {
    if (page !== "sharing" && page !== "insights") return;
    // Deferred a frame: these loaders can reset state synchronously (no
    // project selected), and that needs to land outside the effect's own
    // synchronous pass.
    return scheduleLoad(() => { loadCollaborators(); void loadRequests(); });
  }, [page, loadCollaborators, loadRequests]);

  async function decide(r: AccessRequest, approve: boolean, permission = "read", minutes?: number | null) {
    try {
      await api(`/access-requests/${r.id}/${approve ? "approve" : "deny"}`, {
        method: "POST", body: JSON.stringify(approve ? { permission, access_minutes: minutes } : {}),
      });
      setRequests((prev) => prev.filter((x) => x.id !== r.id));
      notify(approve ? `${r.email} has ${permission} access to ${r.project_name}.` : `Declined ${r.email}'s request.`);
      if (approve && project?.ID === r.project_id) loadCollaborators();
    } catch (e) { setError((e as Error).message); }
  }

  // Project and environment resolve as a waterfall, so anything downstream of
  // them is still loading while either is in flight.
  const contextLoading = loadingProjects || loadingEnv;
  const overview = page === "overview" && !ownRoute;
  const getAudit = useCallback(async () => {
    const org = myOrg || (await api<{OrganizationID:string}>("/me")).OrganizationID;
    if (!org) throw new Error("Workspace unavailable.");
    return checkedList(await api<Event[]>("/orgs/" + org + "/audit-events"));
  }, [myOrg]);
  const getCount = useCallback(async () => {
    const summary = await api<{ secrets: number }>("/projects?summary=counts");
    if (!Number.isSafeInteger(summary?.secrets) || summary.secrets < 0) throw new Error("Secret count unavailable.");
    return summary.secrets;
  }, []);
  const audit = useResource(overview ? getAudit : null);
  const count = useResource(overview && !projectsError ? getCount : null);

  const projectEvents = project ? events.filter((x) => x.project_id === project.ID) : [];
  const eventsPending = loadingEvents && !projectEvents.length;

  async function deleteEnvironment(e: Env) {
    await api(`/environments/${e.ID}`, { method: "DELETE" });
    setDeletingEnv(undefined);
    notify(`Deleted environment ${e.Name}.`);
    // Fall back to the default (first created) environment.
    setEnv(undefined);
    await loadEnv();
  }

  async function deleteProject(p: Project) {
    await api(`/projects/${p.ID}`, { method: "DELETE" });
    setDeleting(undefined);
    notify(`Deleted ${p.Name}.`);
    await loadProjects();
    if (page === "settings") router.push("/dashboard/projects");
  }

  async function revokeCollaborator(c: Collaborator) {
    if (!project || !await ask(c.status === "pending" ? {
      title: "Cancel invitation?",
      description: `${c.email} will no longer be able to use this invitation to join ${project.Name}.`,
      action: "Cancel invitation",
    } : {
      title: "Remove access?",
      description: `Remove this access grant for ${c.email} in ${project.Name}.`,
      action: "Remove access",
    })) return;
    try {
      const path = c.status === "pending" ? `/projects/${project.ID}/invitations/${c.id}` : `/projects/${project.ID}/collaborators/${c.id}`;
      await api(path, { method: "DELETE" });
      setCollaborators((prev) => prev.filter((x) => x.id !== c.id));
      notify(c.status === "pending" ? `Cancelled the invitation to ${c.email}.` : `Removed ${c.email}'s access.`);
    } catch (e) { setError((e as Error).message); }
  }

  const filterInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (page !== "secrets" || modal || paletteOpen || deleting || deletingEnv) return;
    const focusFilter = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
      if (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.closest("input,textarea,select,[role=dialog]"))) return;
      if (!filterInput.current) return;
      event.preventDefault();
      filterInput.current.select();
    };
    window.addEventListener("keydown", focusFilter);
    return () => window.removeEventListener("keydown", focusFilter);
  }, [page, modal, paletteOpen, deleting, deletingEnv]);
  const keys = useMemo(() => {
    const found = filterKeys(snap.values, query);
    return [...found].sort((a, b) => (sort === "az" ? a.localeCompare(b) : b.localeCompare(a)));
  }, [snap.values, query, sort]);
  const visibleKeys = useMemo(() => keys.slice(0, visibleSecrets), [keys, visibleSecrets]);
  const secretCount = useMemo(() => Object.keys(snap.values).length, [snap.values]);
  const rotationFailedSet = useMemo(() => new Set(rotationFailed), [rotationFailed]);
  const projectOptions = useMemo(() => projects.map((p) => ({ value: p.ID, label: p.Name })), [projects]);

  useEffect(() => {
    if (!project) return;
    try { localStorage.setItem("envi.project", project.ID); } catch { /* Storage disabled */ }
  }, [project]);
  useEffect(() => {
    if (!project || project === lastProject) return;
    const frame = requestAnimationFrame(() => setProject(project));
    return () => cancelAnimationFrame(frame);
  }, [project, lastProject]);
  function onProjectChange(id: string) {
    const next = projects.find(p => p.ID === id);
    if (!next || id === project?.ID) return;
    const query = new URLSearchParams({ project: id });
    if (projectScopedAgents) query.set("scope", "project");
    window.history.pushState(null, "", path + "?" + query);
    setProject(next);
    window.scrollTo(0, 0);
  }
  const onEnvChange = useCallback((id:string)=>{
    if (!project) return;
    const url = new URL(location.href);
    url.searchParams.set("project",project.ID);
    url.searchParams.set("environment",id);
    window.history.replaceState(null,"",url);
    setEnv(envs.find(e=>e.ID===id));
  },[envs,project]);
  const visibleProjects = useMemo(() => {
    const q = projectQuery.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter((p) => p.Name.toLowerCase().includes(q) || (p.Description ?? "").toLowerCase().includes(q));
  }, [projects, projectQuery]);
  const inProject = page !== "overview" && page !== "projects" && page !== "audit";

  async function submit(type: string, data: Record<string, string>, minutes?: number | null) {
    if (type === "project") {
      // The org id /me already supplied at load is reused; only a create
      // that races the first load still needs the extra round trip.
      const orgId = myOrg ?? (await api<{ OrganizationID: string }>("/me")).OrganizationID;
      const created = await api<Project>("/projects", { method: "POST", body: JSON.stringify({ org_id: orgId, name: data.name, description: data.description ?? "" }) });
      await loadProjects();
      setProjectQuery("");
      if (created?.ID) {
        setProject(created);
        router.push("/dashboard/secrets");
      }
      notify(`Created project ${data.name}.`);
    }
    if (type === "secret" && env) {
      const envId = env.ID;
      const projectId = projectRef.current?.ID;
      const existed = data.key in snap.values;
      const values = { ...snap.values, [data.key]: data.value ?? "" };
      const x = await api<{ revision: number }>(`/environments/${envId}/secrets/snapshot`, { method: "PUT", body: JSON.stringify({ values, expected_revision: snap.revision }) });
      if (!isCurrentContext(envId, projectId)) return;
      setSnap({ values, revision: x.revision });
      notify(`${existed ? "Updated" : "Added"} ${data.key}.`);
    }
    if (type === "environment" && project) {
      const pid = project.ID;
      const created = await api<Env>(`/projects/${pid}/environments`, { method: "POST", body: JSON.stringify({ name: data.name, is_production: data.is_production === "on" }) });
      await loadEnv();
      if (!isCurrentContext(undefined, pid)) return;
      setEnv(created);
      notify(`Created environment ${created.Name}.`);
    }
    if (type === "share") {
      // No environment loaded means nowhere to invite into: say so in the
      // dialog instead of silently closing as if the invite had sent.
      if (!project || !env) throw new Error("Select a project and environment first.");
      const projectId = project.ID;
      const envId = env.ID;
      // One invite per address: the dialog takes a comma-separated list.
      const emails = (data.email ?? "").split(",").map((e) => e.trim()).filter(Boolean);
      if (!emails.length) throw new Error("Enter at least one email address.");
      const results = await Promise.allSettled(emails.map((email) => api<{ Token: string }>(`/projects/${projectId}/invitations`, {
        method: "POST", body: JSON.stringify({ email, environment_id: envId, permission: data.permission, access_minutes: minutes }),
      })));
      const sent: string[] = [];
      const failed: string[] = [];
      results.forEach((result, i) => {
        const email = emails[i];
        if (result.status === "fulfilled") sent.push(email);
        else failed.push(`${email}: ${result.reason instanceof Error ? result.reason.message : "Request failed"}`);
      });
      if (!isCurrentContext(envId, projectId)) return;
      loadCollaborators();
      if (failed.length) throw new Error(sent.length ? `Invitation sent to ${sent.join(", ")}; failed for ${failed.join(", ")}` : `Failed for ${failed.join(", ")}`);
      notify(emails.length > 1 ? `Invitations sent to ${emails.length} addresses.` : `Invitation sent to ${emails[0]}. They can accept it even without an existing account.`);
    }
    leave(() => { setModal(undefined); })();
  }

  // importValues merges parsed KEY=VALUE pairs into the current project.
  // Throws on failure so both the drop target and the import dialog can react.
  async function importValues(incoming: Record<string, string>, verb = "Imported") {
    if (!env) throw new Error("Select a project first.");
    const count = Object.keys(incoming).length;
    if (!count) throw new Error("No secrets found in that file.");
    const envId = env.ID;
    const projectId = projectRef.current?.ID;
    const values = { ...snap.values, ...incoming };
    const x = await api<{ revision: number }>(`/environments/${envId}/secrets/snapshot`, { method: "PUT", body: JSON.stringify({ values, expected_revision: snap.revision }) });
    if (!isCurrentContext(envId, projectId)) return;
    setSnap({ values, revision: x.revision });
    notify(`${verb} ${count} secret${count > 1 ? "s" : ""} in ${project?.Name ?? "project"}.`);
  }
  // saveToEnvs writes the same secrets to every selected environment, one
  // snapshot at a time. It names where it stopped when one fails halfway, so
  // a partial save never reads as a full one.
  async function saveToEnvs(incoming: Record<string, string>, envIds: string[], rotateKeys: string[]) {
    const startEnvId = env?.ID;
    const startProjectId = projectRef.current?.ID;
    const count = Object.keys(incoming).length;
    if (!count) throw new Error("Add at least one secret.");
    const saved: string[] = [];
    for (const id of envIds) {
      const name = envs.find((e) => e.ID === id)?.Name ?? "an environment";
      try {
        await putSecrets(api, id, incoming, rotateKeys);
        saved.push(name);
      } catch (e) {
        const done = saved.length ? `Saved to ${saved.join(", ")}; ` : "";
        throw new Error(`${done}${name} failed: ${(e as Error).message}`);
      }
    }
    if (startEnvId && envIds.includes(startEnvId) && isCurrentContext(startEnvId, startProjectId)) void loadSecrets();
    notify(`Saved ${count} secret${count > 1 ? "s" : ""} to ${saved.join(", ")}.`);
  }
  async function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    try { await importValues(parseDotenv(await file.text())); } catch (x) { setError((x as Error).message); }
  }

  const toggleReveal = useCallback((k: string) => { setReveal((prev) => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n; }); }, []);
  // Bulk reveal is a one-shot setter, not a mode: afterwards every row still toggles on its own.
  function toggleAll() { setReveal((prev) => (prev.size === keys.length && keys.length > 0 ? new Set() : new Set(keys))); }

  const startInline = useCallback((k: string) => { setInlineKey(k); setDraft(snapRef.current.values[k] ?? ""); }, []);
  const cancelInline = useCallback(() => { setInlineKey(undefined); }, []);
  const onDraftChange = useCallback((v: string) => setDraft(v), []);
  // saveInline writes one row's draft as a new version, like the edit dialog did.
  const saveInline = useCallback(async (k: string) => {
    const envObj = envRef.current;
    if (!envObj || savingInlineRef.current) return;
    const previous = snapRef.current;
    const draftValue = draftRef.current;
    if (draftValue === (previous.values[k] ?? "")) { setInlineKey(undefined); return; }
    const envId = envObj.ID;
    const projectId = projectRef.current?.ID;
    // Optimistic close: the row shows the draft at once (the ref guard above
    // blocks a second submit in the same tick), and a failed PUT reopens the
    // editor with the draft intact, where the non-optimistic code left it.
    savingInlineRef.current = true;
    const values = { ...previous.values, [k]: draftValue };
    setSnap({ values, revision: previous.revision });
    setInlineKey(undefined);
    try {
      const x = await api<{ revision: number }>(`/environments/${envId}/secrets/snapshot`, { method: "PUT", body: JSON.stringify({ values, expected_revision: previous.revision }) });
      if (!isCurrentContext(envId, projectId)) return;
      setSnap({ values, revision: x.revision });
      notify(`Updated ${k}.`);
    } catch (e) {
      if (!isCurrentContext(envId, projectId)) return;
      // A 409 means the snapshot moved under us: resync to the fresh revision
      // (keeping the draft open) instead of restoring the stale one, so the
      // next save PUTs against the current revision rather than conflicting again.
      if ((e as Error & { status?: number }).status === 409) loadSecrets();
      else setSnap(previous);
      setInlineKey(k); setError((e as Error).message); return;
    } finally { savingInlineRef.current = false; }
  }, [isCurrentContext, loadSecrets, notify, setError]);
  // quickAdd saves the quick-add row; pasting several .env lines opens the
  // import panel with them prefilled instead.
  async function quickAdd() {
    if (quickSavingRef.current) return;
    const key = quickKey.trim();
    if (!key) { setQuickError("Enter a key first."); return; }
    if (!env) { setQuickError("Select a project first."); return; }
    const envId = env.ID;
    const projectId = projectRef.current?.ID;
    quickSavingRef.current = true;
    setQuickSaving(true);
    setQuickError("");
    try {
      const values = { ...snap.values, [key]: quickValue };
      const x = await api<{ revision: number }>(`/environments/${envId}/secrets/snapshot`, { method: "PUT", body: JSON.stringify({ values, expected_revision: snap.revision }) });
      if (!isCurrentContext(envId, projectId)) return;
      setSnap({ values, revision: x.revision });
      notify(`Added ${key}.`);
      setQuickKey(""); setQuickValue("");
    } catch (e) {
      if (!isCurrentContext(envId, projectId)) return;
      if ((e as Error & { status?: number }).status === 409) loadSecrets();
      setQuickError((e as Error).message);
    }
    finally { quickSavingRef.current = false; setQuickSaving(false); }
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
  // pasted into a field that wants only the value. The check flips on the
  // click; a blocked clipboard flips it back and says why (without the flip
  // back the click would read as a broken button, not a blocked clipboard).
  const copy = useCallback(async (k: string) => {
    const envId = envRef.current?.ID;
    const projectId = projectRef.current?.ID;
    // A row being edited copies its draft; the draft is what will be saved.
    const text = inlineKeyRef.current === k ? draftRef.current : snapRef.current.values[k];
    setCopied(k);
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    copiedTimerRef.current = setTimeout(() => setCopied((c) => (c === k ? "" : c)), 1200);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      if (isCurrentContext(envId, projectId)) { setCopied((c) => (c === k ? "" : c)); setError("Your browser blocked the clipboard. Reveal the value and copy it by hand."); }
      return;
    }
    if (!isCurrentContext(envId, projectId)) return;
    notify("Secret value copied");
  }, [isCurrentContext, notify, setError]);

  // copyAll puts the whole environment on the clipboard as .env text, which is
  // the format Vercel, Netlify, Render and Fly all accept pasted in bulk. It
  // ignores the key filter: "all" means all, not all of what is on screen.
  async function copyAll() {
    const values = snapRef.current.values;
    const count = Object.keys(values).length;
    if (!count) return;
    const envId = envRef.current?.ID;
    const projectId = projectRef.current?.ID;
    setCopiedAll(true);
    if (copiedAllTimerRef.current) clearTimeout(copiedAllTimerRef.current);
    copiedAllTimerRef.current = setTimeout(() => setCopiedAll(false), 1200);
    try {
      await navigator.clipboard.writeText(formatDotenv(values) + "\n");
      if (!isCurrentContext(envId, projectId)) return;
      notify(`Copied ${count} secret${count > 1 ? "s" : ""} as .env. Paste them into your deployment platform.`);
    } catch {
      if (copiedAllTimerRef.current) clearTimeout(copiedAllTimerRef.current);
      if (isCurrentContext(envId, projectId)) { setCopiedAll(false); setError("Your browser blocked the clipboard. Copy the values one at a time instead."); }
    }
  }
  // copyKey puts a key name (not its value) on the clipboard, for pasting
  // into code or the terminal. Values copy from their own row instead.
  const copyKey = useCallback(async (k: string) => {
    const envId = envRef.current?.ID;
    const projectId = projectRef.current?.ID;
    setCopied(k);
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    copiedTimerRef.current = setTimeout(() => setCopied((c) => (c === k ? "" : c)), 1200);
    try {
      await navigator.clipboard.writeText(k);
    } catch {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      if (isCurrentContext(envId, projectId)) { setCopied((c) => (c === k ? "" : c)); setError("Your browser blocked the clipboard. Copy the key by hand."); }
      return;
    }
    if (!isCurrentContext(envId, projectId)) return;
    notify("Secret name copied");
  }, [isCurrentContext, notify, setError]);
  const removeKey = useCallback(async (k: string) => {
    const envObj = envRef.current;
    if (!envObj || !await ask({
      title: `Delete ${k}?`,
      description: `This removes the secret from ${envObj.Name}. Apps that depend on it may stop working.`,
      action: "Delete secret",
    }) || envRef.current?.ID !== envObj.ID) return;
    const envId = envObj.ID;
    const projectId = projectRef.current?.ID;
    const previous = snapRef.current;
    // The row goes on the confirm, not after the DELETE plus the snapshot
    // reload that used to precede it; a failed DELETE puts it back.
    const values = { ...previous.values };
    delete values[k];
    setSnap({ values, revision: previous.revision });
    try {
      await api(`/environments/${envId}/secrets/${encodeURIComponent(k)}`, { method: "DELETE" });
      if (!isCurrentContext(envId, projectId)) return;
      loadSecrets(); notify(`Deleted ${k}.`);
    } catch (e) {
      if (!isCurrentContext(envId, projectId)) return;
      if ((e as Error & { status?: number }).status === 409) loadSecrets();
      else setSnap(previous);
      setError((e as Error).message);
    }
  }, [ask, isCurrentContext, loadSecrets, notify, setError]);

  const closePalette = useCallback(() => setPaletteOpen(false), [setPaletteOpen]);
  const onPaletteGo = useCallback((path: string) => router.push(path), [router]);
  const onPaletteProject = useCallback((id: string) => { const p = projects.find((x) => x.ID === id); if (p) { setProject(p); router.push("/dashboard/secrets?project=" + p.ID); } }, [projects, router, setProject]);
  const onPaletteEnv = useCallback((id: string) => onEnvChange(id), [onEnvChange]);
  const onPaletteCreateSecret = useCallback(() => { if (envRef.current) setModal("secret"); else setError("Select a project and environment first."); }, [setModal, setError]);
  const onPaletteImport = useCallback(() => { if (envRef.current) setModal("import"); else setError("Select a project and environment first."); }, [setModal, setError]);
  // Memoized so rebuilds only happen when the source data moves; the palette
  // itself is only mounted while open (see its render below).
  const paletteSource = useMemo<PaletteSource>(() => ({
    pages: PALETTE_PAGES,
    projects: projects.map((p) => ({ id: p.ID, name: p.Name })),
    envs: ownRoute ? [] : envs.map((e) => ({ id: e.ID, name: e.Name })),
    projectId: ownRoute ? undefined : project?.ID,
    envId: ownRoute ? undefined : env?.ID,
    keys: needsSnapshot ? Object.keys(snap.values) : [],
    onGo: onPaletteGo,
    onProject: onPaletteProject,
    onEnv: onPaletteEnv,
    onCreateSecret: onPaletteCreateSecret,
    onImport: onPaletteImport,
    onCopyKey: copyKey,
  }), [needsSnapshot, ownRoute, projects, envs, project?.ID, env?.ID, snap.values, onPaletteGo, onPaletteProject, onPaletteEnv, onPaletteCreateSecret, onPaletteImport, copyKey]);

  // Overview and Projects share one library. Other workspace pages use the selected project.
  const showContext = needsSnapshot;
  const titleAction = page === "projects" ? (canCreate && projects.length > 0 ? <button className="button accent" onClick={() => setModal("project")}><Plus />New project</button> : null)
    : page === "sharing" ? (instance
      ? (admin ? <Link className="button primary" href="/dashboard/users"><UserPlus />Give access</Link> : null)
      : <button className="button primary" onClick={() => setModal("share")} disabled={!project || !env}><UserPlus />Invite</button>)
    : page === "activity" || page === "audit" ? <RefreshButton onClick={loadEvents} busy={loadingEvents} />
    : null;

  const [shortcut, setShortcut] = useState("Ctrl K");
  useEffect(() => {
    const frame = requestAnimationFrame(() => setShortcut(/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘ K" : "Ctrl K"));
    return () => cancelAnimationFrame(frame);
  }, []);
  // The expandable rail is the only sidebar (creative-director direction):
  // workspace areas only. Project sections live inside the project.
  const [railOpen, setRailOpen] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => { try { setRailOpen(localStorage.getItem("envi.rail") === "open"); } catch { /* storage disabled */ } });
    return () => cancelAnimationFrame(frame);
  }, []);
  const toggleRail = () => setRailOpen((open) => {
    try { localStorage.setItem("envi.rail", open ? "closed" : "open"); } catch { /* storage disabled */ }
    return !open;
  });
  const railItems = [
    { href: "/dashboard", label: "Overview", icon: Home, active: path === "/dashboard" },
    { href: "/dashboard/projects", label: "Projects", icon: Folder, active: projectScopedAgents || path.startsWith("/dashboard/projects") || (inProject && !ownRoute) },
    { href: "/dashboard/agents?scope=workspace", label: "Agents", icon: Bot, active: path === "/dashboard/agents" && !projectScopedAgents },
    { href: "/dashboard/audit", label: "Audit logs", icon: ScrollText, active: path === "/dashboard/audit" },
    { href: "/dashboard/integrations", label: "Integrations", icon: Layers, active: path === "/dashboard/integrations" },
    ...(admin ? [{ href: "/dashboard/users", label: "Users", icon: Users, active: path === "/dashboard/users" }] : []),
    ...(!instance ? [{ href: "/dashboard/self-host", label: "Self-host", icon: Server, active: path === "/dashboard/self-host" }] : []),
    ...(billing ? [{ href: "/dashboard/billing", label: "Billing", icon: CreditCard, active: path === "/dashboard/billing" }] : []),
    { href: "/settings", label: "Settings", icon: Settings, active: false },
  ];
  const header = <header className="product-topbar">
    {navigation}
    <Link className="top-logo" href="/dashboard" aria-label="Envi dashboard"><Image unoptimized src="/envi-icon.png" alt="" width={24} height={24} /></Link>
    <span className="top-sep" aria-hidden="true">/</span>
    {inProject || projectScopedAgents ? <div className="project-location">
      <Link href="/dashboard/projects" aria-label="Back to projects"><Folder size={16}/><span>Projects</span></Link>
      <span aria-hidden="true">/</span><ProjectSwitcher />
    </div> : <>
      <span className="org-avatar" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>
      <Breadcrumb name={name} path={path} title={path === "/dashboard/self-host" ? "Self-host" : ownRoute ? path.slice(11) : TITLES[page]}/>
    </>}
    {staging && <span className="staging-pill">Staging</span>}
    <div className="top-actions">
      <Link className="top-link" href="/support">Support</Link>
      <button type="button" className="top-search command-trigger" aria-label="Open command palette"
        aria-haspopup="dialog" aria-keyshortcuts="Meta+k Control+k" onClick={() => setPaletteOpen(true)}>
        <Search /><span>Search…</span><kbd aria-hidden="true">{shortcut}</kbd>
      </button>
      <a className="icon-btn top-help" href="/docs" aria-label="Help"><span className="help-mark" aria-hidden="true">?</span></a>
      <ProfileMenu variant="topbar" name={name} email={email} initials={initials} />
    </div>
  </header>;
  const rail = <nav className={"product-rail" + (railOpen ? " open" : "")} aria-label="Primary">
    <div className="rail-items">
      {railItems.map((item) => {
        const Icon = item.icon;
        return <Link key={item.href} href={item.href} className="rail-item" aria-current={item.active ? "page" : undefined} aria-label={item.label} title={railOpen ? undefined : item.label}>
          <Icon aria-hidden="true" /><span className="rail-label">{item.label}</span>
        </Link>;
      })}
    </div>
    <div className="rail-foot">
      <button type="button" className="rail-item rail-toggle" aria-expanded={railOpen} aria-label={railOpen ? "Collapse sidebar" : "Expand sidebar"} title={railOpen ? undefined : "Expand"} onClick={toggleRail}>
        {railOpen ? <ChevronsLeft aria-hidden="true" /> : <ChevronsRight aria-hidden="true" />}
        <span className="rail-label">Collapse</span>
      </button>
      <ProfileMenu variant="rail" expanded={railOpen} name={name} email={email} initials={initials} />
    </div>
  </nav>;

  const shell = (content?: React.ReactNode) => <ProjectNavigation.Provider value={{
    id:project?.ID, options:projectOptions, select:onProjectChange, loading:loadingProjects, error:projectsError,
    create:canCreate ? () => setModal("project") : undefined, refresh:loadProjects
  }}>
    <div className={"product-shell" + (railOpen ? " rail-open" : "")}>
      <a className="skip-link" href="#main-content">Skip to content</a>
      {header}
      {rail}
      <div className="product-main">
        {projectScopedAgents && !project ? <main className="product-page" id="main-content">
          {loadingProjects ? <Skeleton rows={4}/> : <Empty icon={<Folder />} title="Select a project" text={projectsError || "Choose a project to see its agents."} action={<Link className="button secondary" href="/dashboard/projects">Projects</Link>}/>}
        </main> : <Fragment key={projectScopedAgents ? project?.ID : path}>{children}</Fragment>}{content}
        {paletteOpen && <Palette open={paletteOpen} onClose={closePalette} source={paletteSource} />}
        {ownRoute && modal === "project" && <Dialog type="project" close={leave(() => setModal(undefined))} submit={d => submit("project", d)}/>}
      </div>
    </div>
  </ProjectNavigation.Provider>;
  if (ownRoute) return shell();
  return shell(<main className="product-page" id="main-content" tabIndex={-1}>
    {inProject && project && <nav className="project-tabs" aria-label="Project sections">
      <NavIndicator />
      {PROJECT_TABS.map((t) => <Link key={t.path} href={t.path + "?project=" + project.ID} onNavigate={event => navigateWorkspace(t.path + "?project=" + project.ID, event)} className={page === t.page ? "active" : undefined} aria-current={page === t.page ? "page" : undefined}>{t.label}</Link>)}
      <Link href={"/dashboard/agents?scope=project&project=" + project.ID} className={undefined}>Agents</Link>
    </nav>}

    {page === "overview" ? null : <div className="page-title">
      <div><h1>{TITLES[page]}</h1><p>{SUBTITLES[page]}</p></div>
      {titleAction}
    </div>}

    {showContext && project && <><ScopeStrip envs={envs} env={env} contextLoading={contextLoading} envError={envError} onEnvChange={onEnvChange} create={()=>setModal("environment")}/>
    </>}
    {needsEnvironment && envError && <StaleError title="Couldn't load environments" message={envError} stale={false} onRetry={() => void loadEnv()} />}

    {error && <Toast key={"e" + error} kind="error" message={error} onClose={() => setError("")} />}

    {page === "overview" && <Overview name={name} canCreate={canCreate} loading={loadingProjects} projects={projects} secretCount={count.data ?? null} events={audit.data ?? null} projectError={projectsError} retryProjects={loadProjects} countError={count.error} retryCount={count.retry} auditError={audit.error} retryAudit={audit.retry} onNewProject={() => setModal("project")} onOpenProject={(id) => { const p = projects.find((x) => x.ID === id); if (p) { setProject(p); router.push("/dashboard/secrets?project=" + p.ID); } }} />}
    {!inProject && page === "projects" && <>
      <div className="library-bar">
        <div className="library-heading">
          <h2>Project library</h2>
          {!loadingProjects && !projectsError && <span className="library-count" role="status">
            {visibleProjects.length}<span> project{visibleProjects.length === 1 ? "" : "s"}</span>
          </span>}
        </div>
        <div className="panel-search library-search"><Search /><input type="search" placeholder="Search projects" value={projectQuery} onChange={(e) => setProjectQuery(e.target.value)} aria-label="Search projects" /></div>
        <div role="group" aria-label="Project view" className="view-switch">
          <button className="icon-button" aria-label="Grid view" title="Grid view" aria-pressed={!listView} onClick={() => setListView(false)}><LayoutGrid /></button>
          <button className="icon-button" aria-label="List view" title="List view" aria-pressed={listView} onClick={() => setListView(true)}><List /></button>
        </div>
      </div>
      {loadingProjects ? <Skeleton rows={4}/>
        : visibleProjects.length ? <>{projectsError && <StaleError title="Couldn't load projects" message={projectsError} onRetry={() => void loadProjects()} />}<div className={listView ? "project-grid project-list" : "project-grid"}>
          {visibleProjects.map((p) => {
            const deletable = p.OrgID === myOrg;
            return <div key={p.ID} className={"project-card item" + (p.ID === project?.ID ? " active" : "") + (deletable ? " deletable" : "")}>
              {/* Siblings, not nested: a button inside a button is invalid, and
                  it folds the delete label into the card's accessible name. */}
              <button type="button" className="project-select" aria-pressed={p.ID === project?.ID} onClick={() => { setProject(p); router.push("/dashboard/secrets?project=" + p.ID); }}>
                <span className="proj-top">
                  <span className="proj-icon"><Folder aria-hidden="true" /></span>
                  {p.ID === project?.ID && <span className="badge selected">Selected</span>}
                </span>
                <strong>{p.Name}</strong>
                {(p.Description || p.HasFileKey) && <span className="proj-desc">{[p.Description, p.HasFileKey && "Encrypted .env key"].filter(Boolean).join(" · ")}</span>}
                <span className="proj-meta"><Layers aria-hidden="true" />{p.Environments} environment{p.Environments === 1 ? "" : "s"}<ArrowRight aria-hidden="true" /></span>
              </button>
              {deletable && <button type="button" className="icon-btn danger proj-delete" title={`Delete ${p.Name}`} aria-label={`Delete ${p.Name}`} onClick={() => setDeleting(p)}><Trash2 /></button>}
            </div>;
          })}
        </div></>
        : <Empty icon={<Folder />} title={projectsError ? "Couldn't load projects" : projectQuery ? `No projects match "${projectQuery}"` : "No projects yet"}
            text={projectsError ? `${projectsError} Check your connection and try again.` : projectQuery ? "Try a different search." : canCreate ? "Create a project to hold your first secrets." : "Ask your administrator for access to a project."}
            action={projectsError ? <button className="button secondary" onClick={() => loadProjects()}><RefreshCw />Retry</button> : projectQuery ? <button className="button secondary" onClick={() => setProjectQuery("")}>Clear filter</button> : canCreate ? <button className="button primary" onClick={() => setModal("project")}><Plus />New project</button> : undefined} />}
    </>}

    {inProject && !loadingProjects && projectsError ? <StaleError title="Couldn’t load projects" message={projectsError} stale={false} onRetry={loadProjects} />
      : inProject && !loadingProjects && !project ? <Empty icon={<Folder/>} title="Select a project" text="Choose or create a project to continue." action={<Link className="button primary" href="/dashboard/projects">Projects</Link>}/>
      : inProject && envError ? null : <>
    {page === "rotation" && project && (secretsError ? <StaleError title="Couldn’t load secrets" message={secretsError} stale={false} onRetry={() => void loadSecrets()} />
      : contextLoading || loadingSecrets || loadingRotations ? <Skeleton rows={4}/>
      : !env ? <Empty icon={<Folder/>} title="No environment" text="Create an environment to set up rotation."/>
      : rotationFailed.length ? <StaleError title="Schedules unavailable" message="Refresh to check your rotation settings." stale={false} onRetry={() => setRotationReload(n => n+1)} />
      : <RotationList key={env.ID} values={snap.values} policies={rotations} busy={rotationBusy} change={toggleRotation} rotate={rotateNow} href={"/dashboard/secrets?project="+project.ID} />)}
    {page === "secrets" && env && project && !contextLoading && <div className="agent-tools" key={env.ID}>
      <SecretTools project={project.ID} scope={project.Name + " / " + env.Name + (env.Production ? " (production)" : "")}
        env={env.ID} revision={snap.revision} api={api} reload={loadSecrets} />
    </div>}
    {page === "secrets" && project && <section className={"panel drop-target" + (dragging ? " dragging" : "")}
      onDragOver={(e) => { if (project) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={() => setDragging(false)} onDrop={onDrop}>
      <div className="panel-head">
        <div className="panel-search"><Search /><input ref={filterInput} aria-keyshortcuts="/" placeholder="Filter keys   /" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Filter keys" type="search" onKeyDown={e => { if (e.key === "Escape") setQuery(""); }} /></div>
        <div className="panel-tools">
          {!loadingSecrets && !contextLoading && !secretsError && env && <span className="badge">Rev {snap.revision}</span>}
          <button className="button ghost" title={sort === "az" ? "Sorted A to Z" : "Sorted Z to A"} onClick={() => setSort((s) => (s === "az" ? "za" : "az"))}><ArrowUpDown />{sort === "az" ? "A–Z" : "Z–A"}</button>
          {keys.length > 0 && <button className="button ghost" onClick={toggleAll}>{reveal.size === keys.length ? <EyeOff /> : <Eye />}{reveal.size === keys.length ? "Hide all" : "Show all"}</button>}
          <RefreshButton onClick={() => loadSecrets()} busy={loadingSecrets} />
          {/* Disabled while loading as well as when empty: `snap` still holds
              the environment you just switched away from until the new one
              arrives, and copying those by mistake is how production secrets
              end up pasted somewhere they don't belong. */}
          <button className="button secondary" title="Copy every secret as .env text" onClick={copyAll}
            disabled={contextLoading || loadingSecrets || !!secretsError || !secretCount}>
            {copiedAll ? <><Check />Copied</> : <><ClipboardList />Copy all</>}
          </button>
          <div className="add-menu" ref={addMenuRef}>
            <button className="button accent" disabled={!project || !env} ref={addMenuTriggerRef}
              onClick={() => (addMenu ? setAddMenu(false) : setAddMenu(true))}
              aria-expanded={addMenu} aria-haspopup="menu"><Plus />Add secrets<ChevronDown /></button>
            {addMenu && <div className="add-menu-list" role="menu">
              <button role="menuitem" onClick={() => { closeAddMenu(true); setModal("secret"); }}><KeyRound />New secret</button>
              <button role="menuitem" onClick={() => { closeAddMenu(true); setModal("import"); }}><Upload />Upload .env file</button>
              <button role="menuitem" onClick={() => { closeAddMenu(true); setImportPrefill(""); setModal("import"); }}><ClipboardList />Paste secrets</button>
            </div>}
          </div>
        </div>
      </div>
      {dragging && <div className="drop-hint"><UploadCloud />Drop a .env file to import its keys</div>}
      {contextLoading || loadingSecrets ? <Skeleton rows={4}/> : keys.length ? <div className="data-table secrets-table">
        <div className="thead"><span>Key</span><span>Value</span><span>Rotation</span><span /></div>
        {visibleKeys.map((k) => <SecretRow key={k} k={k} value={snap.values[k] ?? ""} revealed={reveal.has(k)} editing={inlineKey === k} draft={inlineKey === k ? draft : ""} rotation={rotations[k]} rotationKnown={k in rotations} rotationFailed={rotationFailedSet.has(k)} rotationBusy={rotationBusy.has(k)} copied={copied === k} onToggleReveal={toggleReveal} onCopy={copy} onStartInline={startInline} onRemove={removeKey} onToggleRotation={toggleRotation} onSaveInline={saveInline} onCancelInline={cancelInline} onDraftChange={onDraftChange} />)}
        {keys.length > visibleSecrets && <div className="trow show-more-row"><span>{keys.length - visibleSecrets} more key{keys.length - visibleSecrets === 1 ? "" : "s"}</span><span><button className="button secondary" onClick={() => setVisibleSecrets((n) => n + 100)}>Show more</button></span><span /><span /></div>}
        {project && env && <div className="trow quick-add">
          <input value={quickKey} onChange={(e) => { setQuickKey(e.target.value); setQuickError(""); }} onPaste={quickPaste}
            placeholder="New key, or paste .env lines" spellCheck={false} autoComplete="off" aria-label="New secret key" />
          <input value={quickValue} onChange={(e) => setQuickValue(e.target.value)}
            placeholder="Value" spellCheck={false} autoComplete="off" aria-label="New secret value"
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void quickAdd(); } }} />
          <span />
          <div className="cell-actions">
            <button className="button secondary" disabled={quickSaving || (!quickKey.trim() && !quickValue)} onClick={() => void quickAdd()}><Plus />Add</button>
          </div>
        </div>}
        {quickError && <p className="form-error quick-error">{quickError}</p>}
      </div> : secretsError ? <Empty icon={<RefreshCw />} title="Couldn't load secrets" text={`${secretsError} Check your connection and try again.`} action={<button className="button secondary" onClick={() => loadSecrets()}><RefreshCw />Retry</button>} />
        : query && secretCount ? <Empty icon={<Search />} title={`No keys match "${query}"`} text="Try a different key name." action={<button className="button secondary" onClick={() => setQuery("")}>Clear filter</button>} />
        : <Empty icon={<KeyRound />} title={envError ? "Couldn't load environments" : project ? "No secrets yet" : "No project selected"}
          text={envError ? `${envError} Load an environment to view its secrets.` : project ? "Add a secret, or drag a .env file anywhere on this panel to import it." : "Choose a project above to view its secrets."}
          action={envError ? <button className="button secondary" onClick={() => void loadEnv()}><RefreshCw />Retry</button> : project ? <button className="button primary" disabled={!env} onClick={() => setModal("secret")}><Plus />Add secret</button> : undefined} />}
    </section>}
    {page === "secrets" && project && <details className="file-key-panel" key={project.ID}>
      <summary>Encrypted .env files</summary>
      <LocalProjectPanel projectId={project.ID} projectName={project.Name} hasFileKey={!!project.HasFileKey} refresh={loadProjects} />
    </details>}

    {page === "sharing" && project && <AccessMatrix project={project.ID}/>}
    {page === "sharing" && (requestsError || requests.length > 0) && <section className="plain-section">
      <div className="panel-head"><h2>Access requests</h2></div>
      {requestsError && <StaleError title="Couldn't load access requests" message={requestsError} stale={requests.length > 0} onRetry={() => void loadRequests()} />}
      {requests.length > 0 && <div className="data-table">
        <div className="thead"><span>Asked by</span><span>For</span><span /></div>
        {requests.map((r) => <RequestRow key={r.id} request={r} decide={decide} />)}
      </div>}
    </section>}

    {page === "sharing" && <section className="plain-section">
      {contextLoading || loadingCollaborators ? <Skeleton rows={4}/> : <>{collaboratorsError && <StaleError title="Couldn't load collaborators" message={collaboratorsError} stale={collaborators.length > 0} onRetry={() => loadCollaborators()} />}{collaborators.length ? <PeopleSearch key={project?.ID} rows={collaborators} fields={(c) => [c.email, c.permission, c.status, c.status === "pending" ? "invited" : ""]}>
        {(rows) => <div className="data-table access-table">
        <div className="thead"><span>Collaborator</span><span>Role</span><span>Project access</span><span /></div>
        {rows.map((c) => <div className="trow" key={c.id}>
          <span>{c.email}</span>
          <span className="perm-cell">{PERM_ICON[c.permission]}{c.permission}</span>
          <span className="access-cell">
            <span className="val">{c.environment_id ? (envs.find((e) => e.ID === c.environment_id)?.Name ?? "One environment") : "All non-production"}</span>
            <span className={`badge ${c.status === "active" ? "success" : "pending"}`}>
              {{ active: "Active", pending: "Invited", disabled: "Disabled", expired: "Expired" }[c.status]}
            </span>
            {c.status === "pending"
              ? <small>{c.access_minutes ? `${c.access_minutes} min after acceptance` : "No access expiry"}
                  {c.expires_at && ` · Invite open until ${new Date(c.expires_at).toLocaleDateString()}`}</small>
              : c.expires_at && <small>Deadline {new Date(c.expires_at).toLocaleString()}</small>}
          </span>
          <div className="cell-actions">
            {c.can_edit_access && <button type="button" className="icon-btn" title="Manage access"
              aria-label={`Manage access for ${c.email}`} onClick={() => project && setEditingAccess({ projectId: project.ID, member: c })}><Pencil /></button>}
            <button className="icon-btn danger" title={c.status === "pending" ? "Cancel invitation" : "Remove access"} aria-label={c.status === "pending" ? `Cancel invitation to ${c.email}` : `Remove ${c.email}'s access`} onClick={() => revokeCollaborator(c)}><Trash2 /></button>
          </div>
        </div>)}
      </div>}
      </PeopleSearch> : !collaboratorsError && <Empty icon={<UserPlus />} title={project ? "No collaborators yet" : "No project selected"}
          text={!project ? "Choose a project above." : instance ? "People given this project on the Users page appear here." : "Invited people appear here until they accept."}
          action={!project ? undefined : instance ? (admin ? <Link className="button primary" href="/dashboard/users"><UserPlus />Give access</Link> : undefined) : <button className="button primary" disabled={!env} onClick={() => setModal("share")}><UserPlus />Invite</button>} />}
      </>}
    </section>}

    {page === "activity" && <section className="panel">
      {eventsPending ? <Skeleton rows={4}/> : <>{eventsError && <StaleError title="Couldn't load activity" message={eventsError} stale={projectEvents.length > 0} onRetry={() => loadEvents()} />}{projectEvents.length ? <Timeline events={projectEvents} /> : !eventsError && <Empty icon={<Activity />} title="No activity yet" text="Reads, writes, and deletes in this project will show up here." />}</>}
    </section>}
    {page === "audit" && <section className="panel">
      {loadingEvents && !events.length ? <Skeleton rows={4}/> : <>{eventsError && <StaleError title="Couldn't load audit logs" message={eventsError} stale={events.length > 0} onRetry={() => loadEvents()} />}{events.length ? <div className="data-table audit-table">
        <div className="thead"><span>Event</span><span>Project</span><span>Actor</span><span>Target</span><span>When</span></div>
        {events.map((x, i) => <div className="trow" key={i}>
          <strong>{actionLabel(x.action)}</strong>
          <span>{x.project_name || "Workspace"}{x.environment_name ? <small> / {x.environment_name}</small> : null}</span>
          <span>{x.actor || "Service token"}</span>
          <span>{x.target_type}{x.target_id ? <> · <code>{x.target_id.slice(0, 8)}</code></> : null}</span>
          <time dateTime={x.created_at} title={new Date(x.created_at).toLocaleString()}>{relativeTime(x.created_at)}</time>
        </div>)}
      </div> : !eventsError && <Empty icon={<Activity />} title="No activity yet" text="Reads, writes, and deletes across the workspace will show up here." />}</>}
    </section>}


    {page === "settings" && project && <ProjectSettings key={project.ID} project={project} envs={envs}
      onSaved={(updated) => { setProjects((prev) => prev.map((x) => x.ID === updated.ID ? { ...x, ...updated } : x)); setProject((prev) => prev?.ID === updated.ID ? { ...prev, ...updated } : prev); notify("Project settings saved."); }}
      onDelete={() => setDeleting(project)} onDeleteEnv={(e) => setDeletingEnv(e)} onEnvSaved={() => void loadEnv()} notify={notify} setError={setError} />}
    {page === "insights" && <>
      <div className="stat-cards">
        <Stat icon={<KeyRound />} label="Secrets in this environment" value={secretsError ? "—" : secretCount} loading={contextLoading || loadingSecrets}
          action={secretsError ? <button className="button ghost" onClick={() => loadSecrets()} aria-label="Retry loading secrets"><RefreshCw />Retry</button> : undefined} />
        <Stat icon={<Layers />} label="Environments" value={envs.length} loading={contextLoading} />
        <Stat icon={<RotateCw />} label="Rotation on"
          value={secretsError ? "—" : `${Object.values(rotations).filter((r) => r.enabled).length} of ${secretCount - rotationFailed.length}${rotationFailed.length ? ` · ${rotationFailed.length} unknown` : ""}`}
          loading={contextLoading || loadingSecrets || loadingRotations}
          action={secretsError ? <button className="button ghost" onClick={() => loadSecrets()} aria-label="Retry loading secrets"><RefreshCw />Retry</button> : rotationFailed.length ? <button className="button ghost" onClick={() => setRotationReload((n) => n + 1)} aria-label="Retry loading rotation schedules"><RefreshCw />Retry</button> : undefined} />
        <Stat icon={<Users />} label="Collaborators" value={collaboratorsError ? "—" : collaborators.length} loading={contextLoading || loadingCollaborators}
          action={collaboratorsError ? <button className="button ghost" onClick={() => loadCollaborators()} aria-label="Retry loading collaborators"><RefreshCw />Retry</button> : undefined} />
      </div>
      <section className="panel">
        <div className="panel-head"><h2>Recent changes</h2><Link className="button ghost" href={project ? "/dashboard/activity?project=" + project.ID : "/dashboard/activity"}>Audit log<ArrowRight /></Link></div>
        {eventsPending ? <Skeleton rows={4}/> : <>{eventsError && <StaleError title="Couldn't load activity" message={eventsError} stale={projectEvents.length > 0} onRetry={() => loadEvents()} />}{projectEvents.length ? <Timeline events={projectEvents.slice(0, 5)} /> : !eventsError && <Empty icon={<Activity />} title="No activity yet" text="Reads, writes, and deletes on your secrets will show up here." />}</>}
      </section>
    </>}

    </>}

    {deleting && <ConfirmDelete title={`Delete ${deleting.Name}`} name={deleting.Name}
      warning="Its environments, secrets, history and collaborator access go with it. This can't be undone."
      close={leave(() => setDeleting(undefined))} onDelete={() => deleteProject(deleting)} />}
    {deletingEnv && <ConfirmDelete title={`Delete ${deletingEnv.Name}`} name={deletingEnv.Name}
      warning="Every secret in this environment, and its history, goes with it. Other environments in the project are untouched."
      close={leave(() => setDeletingEnv(undefined))} onDelete={() => deleteEnvironment(deletingEnv)} />}
    {modal === "import" && <ImportDialog projectName={project?.Name || ""} initial={importPrefill}
      close={leave(() => { setImportPrefill(""); setModal(undefined); })} onImport={importValues} />}
    {modal === "secret" && <AddSecretsDialog existing={snap.values} envs={envs.map((e) => ({ id: e.ID, name: e.Name }))} envId={env?.ID}
      close={leave(() => setModal(undefined))} onSave={async (v, ids, keys) => { await saveToEnvs(v, ids, keys); leave(() => setModal(undefined))(); }} />}
    {modal && modal !== "import" && modal !== "secret" && <Dialog type={modal} close={leave(() => setModal(undefined))} submit={(d, minutes) => submit(modal, d, minutes)} />}
    {page === "sharing" && editingAccess && project?.ID === editingAccess.projectId && <Dialog
      key={editingAccess.member.id} type="member" member={editingAccess.member}
      close={leave(() => setEditingAccess(undefined))}
      submit={async (data, minutes) => {
        const enabled = data.member_enabled === "on";
        const changedEnabled = enabled !== (editingAccess.member.status !== "disabled") ? enabled : undefined;
        if (changedEnabled === undefined && minutes === undefined) {
          leave(() => setEditingAccess(undefined))();
          return;
        }
        await api(`/projects/${editingAccess.projectId}/collaborators/${editingAccess.member.id}`, {
          method: "PATCH", body: JSON.stringify({ enabled: changedEnabled, expires_in_minutes: minutes }),
        });
        leave(() => setEditingAccess(undefined))();
        notify("Collaborator access saved.");
        loadCollaborators();
      }} />}
  </main>);
}

const MASKED_VALUE = "•".repeat(12);

// SecretRow is one secret line. Memoized with primitive props (revealed,
// editing and copied are booleans; the callbacks are stable refs-based
// handlers) so a keystroke in the filter, the inline draft, or a rotation
// fetch landing for another key does not repaint every row in a 100+ key
// environment — only the row it touched.
const SecretRow = memo(function SecretRow({ k, value, revealed, editing, draft, rotation, rotationKnown, rotationFailed, rotationBusy, copied, onToggleReveal, onCopy, onStartInline, onRemove, onToggleRotation, onSaveInline, onCancelInline, onDraftChange }: {
  k: string; value: string; revealed: boolean; editing: boolean; draft: string;
  rotation?: Rotation; rotationKnown: boolean; rotationFailed: boolean; rotationBusy: boolean; copied: boolean;
  onToggleReveal: (k: string) => void; onCopy: (k: string) => void; onStartInline: (k: string) => void;
  onRemove: (k: string) => void; onToggleRotation: (k: string) => void;
  onSaveInline: (k: string) => void; onCancelInline: () => void; onDraftChange: (v: string) => void;
}) {
  const rotationTitle = rotationFailed ? "Rotation schedule unknown" : !rotationKnown ? "Loading rotation schedule…" : rotation?.enabled ? `Rotates every ${rotation.interval_days} days` : "Rotation off";
  return <div className={"trow" + (editing ? " editing" : "")}>
    <code>{k}</code>
    {editing ? <div className="inline-edit">
      <input value={draft} onChange={(e) => onDraftChange(e.target.value)} autoFocus spellCheck={false} autoComplete="off"
        aria-label={`Value for ${k}`} placeholder="secret value"
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); void onSaveInline(k); }
          else if (e.key === "Escape") onCancelInline();
        }} />
      <button className="icon-btn" title="Save (Cmd+Enter)" aria-label={`Save ${k}`} disabled={draft === value} onClick={() => void onSaveInline(k)}><Check /></button>
      <button className="icon-btn" title="Discard (Esc)" aria-label={`Discard changes to ${k}`} onClick={onCancelInline}><Undo2 /></button>
    </div> : <code className="val">{revealed ? value : MASKED_VALUE}</code>}
    <div className="rotation-cell">
      {!rotation?.enabled && !canRotate(k,value) ? <span title="Ordinary variable or externally managed credential">—</span> :
      <button type="button" role="switch" aria-checked={rotationKnown && !rotationFailed ? rotation?.enabled : undefined} aria-label={!rotationKnown || rotationFailed ? `Rotation for ${k}, status unknown` : `Rotation for ${k}`}
        title={rotationTitle}
        className={"rotation-switch" + ((rotation?.enabled ?? false) ? " on" : "")}
        disabled={rotationBusy || !rotationKnown || rotationFailed} onClick={() => void onToggleRotation(k)}>
        <span className="rotation-knob" />
      </button>}
    </div>
    <div className="cell-actions">
      <button className="icon-btn" title={revealed ? "Hide" : "Reveal"} aria-label={revealed ? `Hide value for ${k}` : `Reveal value for ${k}`} aria-pressed={revealed} onClick={() => onToggleReveal(k)}>{revealed ? <EyeOff /> : <Eye />}</button>
      <button className="icon-btn" title="Copy" aria-label={copied ? `Copied ${k}` : `Copy value for ${k}`} onClick={() => void onCopy(k)}>{copied ? <Check /> : <Clipboard />}</button>
      {!editing && <button className="icon-btn" title="Edit" aria-label={`Edit ${k}`} onClick={() => onStartInline(k)}><Pencil /></button>}
      <button className="icon-btn danger" title="Delete" aria-label={`Delete ${k}`} onClick={() => void onRemove(k)}><Trash2 /></button>
    </div>
  </div>;
});

// RequestRow is one access request: who asked, for what, and the access to give them.
function RequestRow({ request: r, decide }: {
  request: AccessRequest;
  decide: (r: AccessRequest, approve: boolean, permission?: string, minutes?: number | null) => Promise<void>;
}) {
  const [permission, setPermission] = useState("read");
  const [busy, setBusy] = useState(false);
  const act = async (approve: boolean, minutes?: number | null) => { setBusy(true); await decide(r, approve, permission, minutes); setBusy(false); };
  return <div className="trow">
    <span>{r.email}<small className="val"> · <time dateTime={r.created_at} title={new Date(r.created_at).toLocaleString()}>{relativeTime(r.created_at)}</time></small></span>
    <span>{r.project_name}{r.environment_name ? ` · ${r.environment_name}` : ""}</span>
    <form className="request-access-form" onSubmit={(event) => {
      event.preventDefault();
      void act(true, accessMinutes(new FormData(event.currentTarget)));
    }}>
      <div className="cell-actions request-actions">
        <Select ariaLabel="Access to give" value={permission} onChange={setPermission} options={[{ value: "read", label: "Read" }, { value: "write", label: "Write" }, { value: "manage", label: "Manage" }]} />
        <button className="button secondary" disabled={busy}><Check />Approve</button>
        <button type="button" className="button secondary" disabled={busy} onClick={() => act(false)}>Decline</button>
      </div>
      <details><summary>Expiry options</summary><AccessExpiry hint="The timer starts when you approve access." /></details>
    </form>
  </div>;
}

// Inline load-failure banner shown above a stale list: the list stays on
// screen but is labelled as last-loaded, with a Retry, instead of the error
// being unreachable behind the non-empty branch (or silently swallowed).
function StaleError({ title, message, onRetry, stale = true }: { title: string; message: string; onRetry: () => void; stale?: boolean }) {
  return <div className="load-error" role="alert">
    <strong>{title}</strong>
    <p>{message} {stale ? "Showing the last loaded list — it may be out of date." : "Check your connection and try again."}</p>
    <button className="button secondary" onClick={onRetry}><RefreshCw />Retry</button>
  </div>;
}

function Empty({ icon, title, text, action }: { icon: React.ReactNode; title: string; text: string; action?: React.ReactNode }) {
  return <div className="empty"><div className="empty-icon">{icon}</div><strong>{title}</strong><p>{text}</p>{action}</div>;
}

// Placeholder rows shaped like the content they stand in for, so the page
// reads as "arriving" rather than stalled, and nothing shifts when it lands.
function Stat({ icon, label, value, loading, action }: { icon: React.ReactNode; label: string; value: React.ReactNode; loading: boolean; action?: React.ReactNode }) {
  return <div className="stat-card"><div className="stat-icon">{icon}</div><span>{label}</span>{loading ? <Skeleton/> : <><strong>{value}</strong>{action}</>}</div>;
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
        <time className="activity-when" dateTime={x.created_at} title={new Date(x.created_at).toLocaleString()}>{relativeTime(x.created_at)}</time>
      </div>;
    })}
  </div>;
}

// Dialogs: focus the first field on open, trap Tab inside, Escape closes
// (via the form's own keydown; a Select stops its Escape at its trigger,
// so only the Select closes), and restore focus to the trigger on unmount.
function useDialogA11y(formRef: { current: HTMLFormElement | null }, onClose: () => void) {
  const previousFocus = useRef<Element | null>(null);
  useEffect(() => {
    // Capture the trigger here, before focusing the first field. Dialog
    // fields must not use autoFocus: it would move focus into the dialog
    // before this runs and be mistaken for the trigger, so cleanup would
    // "restore" focus to a detached dialog node instead of the trigger.
    const active = document.activeElement;
    if (!previousFocus.current && active && !formRef.current?.contains(active)) previousFocus.current = active;
    formRef.current?.querySelector<HTMLElement>("input:not([type='hidden']):not([disabled]), textarea:not([disabled]), select:not([disabled])")?.focus();
    return () => {
      const el = previousFocus.current as HTMLElement | null;
      if (el?.isConnected) el.focus?.();
    };
  }, [formRef]);
  return (e: React.KeyboardEvent<HTMLFormElement>) => {
    if (e.key === "Escape") { e.preventDefault(); onClose(); return; }
    if (e.key !== "Tab" || !formRef.current) return;
    const focusable = Array.from(formRef.current.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([type='hidden']):not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href]")).filter((el) => el.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
}

const DIALOG_META: Record<string, { title: string; sub?: string }> = {
  project: { title: "New project" },
  share: { title: "Invite collaborator", sub: "They'll get an email with a link to accept. Separate several addresses with commas." },
  environment: { title: "New environment", sub: "A separate set of secrets in this project." },
  member: { title: "Manage collaborator access" },
};
function Dialog({ type, close, submit, member }: {
  type: "project" | "share" | "environment" | "member"; close: () => void;
  submit: (d: Record<string, string>, minutes?: number | null) => Promise<void>; member?: Collaborator;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Controlled so the glass Select can mirror it into a hidden input, which
  // is what keeps this form readable through FormData.
  const [permission, setPermission] = useState("read");
  const meta = DIALOG_META[type];
  const titleId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  // A submit in flight is not cancellable by dismissal: backdrop, Escape and
  // X all route through this guard so the mutation cannot land afterwards.
  const tryClose = () => { if (!busy) close(); };
  const onDialogKeyDown = useDialogA11y(formRef, tryClose);
  return <div className="dialog-backdrop" onMouseDown={tryClose}>
    <form ref={formRef} className="dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onDialogKeyDown} onMouseDown={(e) => e.stopPropagation()} onSubmit={async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault(); setBusy(true); setError("");
      const form = new FormData(e.currentTarget);
      try { await submit(Object.fromEntries(form.entries()) as Record<string, string>, accessMinutes(form)); }
      catch (x) { setBusy(false); setError((x as Error).message); }
    }}>
      <header><h2 id={titleId}>{meta.title}</h2><button type="button" onClick={tryClose} disabled={busy} aria-label="Close dialog"><X width={18} height={18} /></button></header>
      {meta.sub && <p className="dialog-sub">{meta.sub}</p>}
      {member && <>
        <p className="dialog-sub">{member.email} · {member.permission} access</p>
        <AccessSwitch name="member_enabled" label="Access enabled" defaultChecked={member.status !== "disabled"}
          hint="Turn off to pause all this collaborator’s grants in this project." />
        <AccessExpiry expiresAt={member.expires_at ?? null} hint="The timer applies to this grant and starts when you save." />
      </>}
      {type === "project" && <><Field name="name" label="Project name" placeholder="acme-api" /><label>Description<textarea name="description" placeholder="What is this project for?" /></label></>}
      {type === "environment" && <><Field name="name" label="Name" placeholder="production" /><label className="checkbox-field"><input type="checkbox" name="is_production" /><span><strong>Production environment</strong>Org members lose automatic access — each person needs an explicit grant.</span></label></>}
      {type === "share" && <><Field name="email" label="Emails" placeholder="teammate@company.com, other@company.com" /><div className="field"><span>Permission</span><Select name="permission" ariaLabel="Permission" value={permission} onChange={setPermission} options={[{ value: "read", label: "Read — view and pull" }, { value: "write", label: "Write — push and change" }, { value: "manage", label: "Manage — invite and manage access" }]} /></div></>}
      {type === "share" && <AccessExpiry hint="The timer starts when the invitation is accepted." />}
      {error && <p className="form-error">{error}</p>}
      <button className="button primary" disabled={busy}>{busy && <span className="spinner" />}{busy ? "Saving..." : type === "share" ? "Send invitation" : "Save"}</button>
    </form>
  </div>;
}

function ProjectSettings({ project, envs, onSaved, onDelete, onDeleteEnv, onEnvSaved, notify, setError }: {
  project: Project; envs: Env[]; onSaved: (p: Project) => void; onDelete: () => void;
  onDeleteEnv: (e: Env) => void; onEnvSaved: () => void; notify: (m: string) => void; setError: (m: string) => void;
}) {
  const [name, setName] = useState(project.Name);
  const [description, setDescription] = useState(project.Description ?? "");
  const [busy, setBusy] = useState(false);
  const dirty = name.trim() !== project.Name || description !== (project.Description ?? "");
  return <div className="settings-stack">
    <section className="panel settings-panel" aria-labelledby="settings-general">
      <div className="panel-head"><h2 id="settings-general">General</h2></div>
      <form className="settings-form" onSubmit={async (e) => {
        e.preventDefault(); if (!name.trim() || busy) return; setBusy(true);
        try { onSaved(await api<Project>(`/projects/${project.ID}`, { method: "PATCH", body: JSON.stringify({ name: name.trim(), description }) })); }
        catch (x) { setError((x as Error).message); } finally { setBusy(false); }
      }}>
        <label>Project name<input value={name} onChange={(e) => setName(e.target.value)} required autoComplete="off" /></label>
        <label>Description<input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What this project holds" autoComplete="off" /></label>
        <div className="settings-actions"><button className="button primary" disabled={!dirty || !name.trim() || busy}>{busy ? "Saving..." : "Save changes"}</button></div>
      </form>
    </section>
    <section className="panel settings-panel" aria-labelledby="settings-envs">
      <div className="panel-head"><h2 id="settings-envs">Environments</h2><span className="badge">{envs.length}</span></div>
      <div className="settings-envs">{envs.map((env) => <EnvSettingsRow key={env.ID} env={env} canDelete={envs.length > 1}
        onDelete={() => onDeleteEnv(env)} onSaved={(newName) => { notify(`Environment renamed to ${newName}.`); onEnvSaved(); }} setError={setError} />)}
      </div>
    </section>
    <section className="panel settings-panel danger-zone" aria-labelledby="settings-danger">
      <div className="panel-head"><h2 id="settings-danger">Danger zone</h2></div>
      <div className="danger-row"><div><strong>Delete this project</strong>
        <p>Its environments, secrets, history and collaborator access go with it. This can&apos;t be undone.</p></div>
        <button type="button" className="button danger" onClick={onDelete}>Delete project</button></div>
    </section>
  </div>;
}

function EnvSettingsRow({ env, canDelete, onDelete, onSaved, setError }: { env: Env; canDelete: boolean; onDelete: () => void; onSaved: (name: string) => void; setError: (m: string) => void }) {
  const [name, setName] = useState(env.Name);
  const [busy, setBusy] = useState(false);
  return <form className="settings-env-row" onSubmit={async (e) => {
    e.preventDefault(); if (!name.trim() || busy) return; setBusy(true);
    try { await api(`/environments/${env.ID}`, { method: "PATCH", body: JSON.stringify({ name: name.trim(), is_production: env.Production }) }); onSaved(name.trim()); }
    catch (x) { setError((x as Error).message); } finally { setBusy(false); }
  }}>
    <input aria-label={`Environment name ${env.Name}`} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
    {env.Production && <span className="badge">Production</span>}
    <span className="settings-env-actions">
      <button className="button secondary" disabled={name.trim() === env.Name || !name.trim() || busy}>{busy ? "Saving..." : "Rename"}</button>
      <button type="button" className="button danger-ghost" disabled={!canDelete} title={canDelete ? `Delete ${env.Name}` : "A project needs at least one environment"} onClick={onDelete}>Delete</button>
    </span>
  </form>;
}

function ConfirmDelete({ title, name, warning, close, onDelete }: { title: string; name: string; warning: string; close: () => void; onDelete: () => Promise<void> }) {
  const [typed, setTyped] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const confirmed = typed.trim() === name;
  const titleId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const onDialogKeyDown = useDialogA11y(formRef, () => { if (!busy) close(); });
  return <div className="dialog-backdrop" onMouseDown={busy ? undefined : close}>
    <form ref={formRef} className="dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onDialogKeyDown} onMouseDown={(e) => e.stopPropagation()} onSubmit={async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (!confirmed) return;
      setBusy(true); setError("");
      try { await onDelete(); } catch (x) { setBusy(false); setError((x as Error).message); }
    }}>
      <header><h2 id={titleId}>{title}</h2><button type="button" onClick={close} disabled={busy} aria-label="Close dialog"><X width={18} height={18} /></button></header>
      <p className="dialog-sub">{warning}</p>
      <label>Type <strong>{name}</strong> to confirm<input autoComplete="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} /></label>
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
  onSave: (v: Record<string, string>, envIds: string[], keys: string[]) => Promise<void>;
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
  const titleId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const count = Object.keys(pending).length;
  const typed = key.trim();
  const [length, setLength] = useState("32");
  const [generated, setGenerated] = useState(false);
  const [rotate, setRotate] = useState<boolean>();
  const [queuedRotation, setQueuedRotation] = useState<Record<string,boolean>>({});
  const eligible = Boolean(typed && canRotate(typed,value));
  const selectedRotation = eligible && (rotate ?? (generated && !Object.hasOwn(existing,typed)));
  function resetRotation() { setGenerated(false); setRotate(undefined); }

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
    setQueuedRotation(prev => ({...prev,[typed]:selectedRotation}));
    resetRotation();
    setPending((prev) => ({ ...prev, [typed]: value }));
    setKey(""); setValue(""); setError("");
    keyInput.current?.focus();
  }
  // Pasting KEY=value lines queues them instead of dumping text in the field.
  // Values can hold newlines and "=" themselves, so only the key field parses.
  function onKeyPaste(e: ClipboardEvent<HTMLInputElement>) {
    const text = e.clipboardData.getData("text");
    if (!text.includes("=") && !text.includes("\n")) return;
    resetRotation();
    const found = parseDotenv(text);
    const entries = Object.entries(found);
    if (!entries.length) return;
    e.preventDefault();
    if (entries.length === 1) {
      const [[k, v]] = entries;
      setKey(k); setValue(v); setError("");
    } else {
      setQueuedRotation(prev => ({...prev,...Object.fromEntries(Object.keys(found).map(k => [k,false]))}));
      setPending((prev) => ({ ...prev, ...found }));
      setKey(""); setValue(""); setError("");
    }
    keyInput.current?.focus();
  }
  function queueFile() {
    resetRotation();
    const found = parseDotenv(fileText);
    const n = Object.keys(found).length;
    if (!n) { setError("No valid KEY=VALUE lines found."); return; }
    setQueuedRotation(prev => ({...prev,...Object.fromEntries(Object.keys(found).map(k => [k,false]))}));
    setPending((prev) => ({ ...prev, ...found }));
    setFileText(""); setFileName(""); setError("");
    setMode("add");
    keyInput.current?.focus();
  }
  async function readDroppedFile(file?: File | null) { if (!file) return; setFileName(file.name); setFileText(await file.text()); }
  function remove(k: string) { setQueuedRotation(prev => ({...prev,[k]:false})); setPending((prev) => { const next = { ...prev }; delete next[k]; return next; }); }
  function edit(k: string) { setGenerated(false); setRotate(!!queuedRotation[k]); setKey(k); setValue(pending[k]); remove(k); keyInput.current?.focus(); }
  const confirmDiscard = useConfirmation();
  async function tryClose() {
    if (busy) return;
    if ((count || typed) && !await confirmDiscard({
      title: "Discard unsaved secrets?",
      description: "Your draft will be lost. Saved secrets will stay unchanged.",
      action: "Discard draft",
    })) return;
    close();
  }
  const onDialogKeyDown = useDialogA11y(formRef, tryClose);
  async function save() {
    // A pair still in the fields counts too, so nothing typed is lost by skipping Add.
    const values = typed ? { ...pending, [typed]: value } : pending;
    if (!Object.keys(values).length) { setError("Add at least one secret."); return; }
    if (!target.length) { setError("Select at least one environment."); return; }
    setBusy(true); setError("");
    const keys = Object.keys(values).filter(k => k === typed ? selectedRotation : queuedRotation[k] === true && canRotate(k,values[k]));
    try { await onSave(values, target, keys); } catch (x) { setBusy(false); setError((x as Error).message); }
  }
  const total = count + (typed && !(typed in pending) ? 1 : 0);

  return <div className="dialog-backdrop secret-entry" onMouseDown={tryClose}>
    <form ref={formRef} className="dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onDialogKeyDown} onMouseDown={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); add(); }}>
      <header><h2 id={titleId}>Add secrets</h2><button type="button" onClick={tryClose} disabled={busy} aria-label="Close dialog"><X width={18} height={18} /></button></header>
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
        <label>Key<input ref={keyInput} autoComplete="off" spellCheck={false} value={key}
          onChange={(e) => { setKey(e.target.value); setRotate(undefined); }} onPaste={onKeyPaste} placeholder="API_KEY" /></label>
        <div className="field">
          <div className={schedule.controls}>
            <label>Length<input type="number" min={16} max={256} value={length} onChange={e => setLength(e.target.value)} /></label>
            <button type="button" className="button secondary" disabled={!Number.isInteger(+length) || +length < 16 || +length > 256}
              onClick={() => { setValue(generateSecret(+length)); setGenerated(true); setRotate(undefined); }}>Generate</button>
          </div>
          <label>Value
          <textarea value={value} onChange={(e) => { resetRotation(); setValue(e.target.value); }} placeholder="secret value"
            onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); add(); } }} /></label>
          {eligible && <div className={schedule.controls}><label><input type="checkbox" checked={selectedRotation} onChange={e => setRotate(e.target.checked)} />Enable rotation every 30 days</label></div>}
          {eligible && <p className="dialog-sub">Existing schedules keep their frequency. Only rotate values you manage. Envi cannot update the issuing provider.</p>}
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
          {queuedRotation[k] === true && <span className="badge">Rotation on</span>}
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
  const titleId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const tryClose = () => { if (!busy) close(); };
  const onDialogKeyDown = useDialogA11y(formRef, tryClose);
  async function readDroppedFile(file?: File | null) { if (!file) return; setFileName(file.name); setText(await file.text()); }
  const parsed = parseDotenv(text);
  const count = Object.keys(parsed).length;
  return <div className="dialog-backdrop secret-entry" onMouseDown={tryClose}>
    <form ref={formRef} className="dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onDialogKeyDown} onMouseDown={(e) => e.stopPropagation()} onSubmit={async (e) => {
      e.preventDefault();
      if (!count) { setError("No valid KEY=VALUE lines found."); return; }
      setBusy(true); setError("");
      try { await onImport(parsed); close(); } catch (x) { setBusy(false); setError((x as Error).message); }
    }}>
      <header><h2 id={titleId}>Import .env</h2><button type="button" onClick={tryClose} disabled={busy} aria-label="Close dialog"><X width={18} height={18} /></button></header>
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

function ScopeStrip({envs,env,contextLoading,envError,onEnvChange,create}:{
  envs:Env[];env?:Env;contextLoading:boolean;envError:string;
  onEnvChange:(id:string)=>void;create:()=>void;
}) {
  const envOptions = envs.map(e=>({value:e.ID,label:e.Name}));
  return <div className="scope-strip">
      <span className="environment-caption">Environment</span>
      <Select className="scope-select" ariaLabel="Environment" disabled={contextLoading}
        placeholder={contextLoading ? "Loading…" : envError ? "Unavailable" : "Create +"}
        value={env?.ID || ""} options={envOptions} onChange={onEnvChange}
        onCreate={create} createLabel="Create +" />
      {env?.Production && <span className="prod-mark">Production</span>}
    </div>;
}

function Breadcrumb({name,project,path,title}:{name:string;project?:string;path:string;title:string}) {return <span className="topbar-workspace scope-path">
      <Link href="/dashboard">{name}&rsquo;s workspace</Link>
      {project && <><span>/</span><Link href="/dashboard/projects">{project}</Link></>}
      {path!=="/dashboard" && <><span>/</span><b>{title}</b></>}
    </span>;}


function RotationList({values,policies,busy,change,rotate,href}: {
  values: Record<string,string>; policies: Record<string,Rotation>; busy: Set<string>;
  change:(key:string,days?:number)=>void; rotate:(key:string)=>void; href:string;
}) {
  const keys = Object.keys(values).sort();
  if (keys.some(k => !Object.hasOwn(policies,k))) return <Skeleton rows={4}/>;
  const active = keys.filter(k => policies[k].enabled);
  return <>
    <p className={schedule.note}>Envi replaces local values when the environment key is available. Update any services that use the old value. Provider-issued keys must be rotated at the provider.</p>
    {!active.length ? <Empty icon={<RotateCw/>} title="No scheduled rotations" text="Turn on rotation next to an eligible key in Secrets." action={<Link className="button secondary" href={href}>Open Secrets</Link>}/> :
      <div className={schedule.list}>{active.map(k => {
        const policy = policies[k];
        const eligible = canRotate(k,values[k]);
        return <div key={k} className={schedule.row}>
          <div><code>{k}</code><p>{eligible ? policy.rotated_at ? "Last rotated " + new Date(policy.rotated_at).toLocaleString() : "Hasn’t rotated yet" : "Ineligible value · turn off this schedule"}</p></div>
          <div className={schedule.controls}>
            {eligible && <Frequency key={policy.interval_days} name={k} days={policy.interval_days} busy={busy.has(k)} save={n=>change(k,n)}/>}
            {eligible && <button className="button secondary" disabled={busy.has(k)} onClick={()=>rotate(k)}>Rotate now</button>}
            <button className="button ghost" disabled={busy.has(k)} onClick={()=>change(k)}>Turn off</button>
          </div>
        </div>;
      })}</div>}
  </>;
}

function Frequency({name, days, busy, save}: {name:string;days:number;busy:boolean;save:(days:number)=>void}) {
  const [draft,setDraft] = useState(String(days));
  return <form className={schedule.controls} onSubmit={e=>{e.preventDefault(); if (!busy && +draft !== days) save(+draft);}}>
    <label>Every <input type="number" aria-label={`Rotation interval in days for ${name}`} min={1} max={3650} required disabled={busy} value={draft} onChange={e=>setDraft(e.target.value)}/> {+draft===1?"day":"days"}</label>
    {+draft !== days && <button className="button secondary" disabled={busy}>Save</button>}
  </form>;
}
