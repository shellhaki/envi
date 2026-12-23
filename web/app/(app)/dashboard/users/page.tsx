"use client";
import { useConfirmation } from "@/components/confirmation";
import AccessExpiry, { accessMinutes } from "@/components/access-expiry";
import PeopleSearch from "../people-search";
import { Skeleton } from "../resource";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Check, Clipboard, KeyRound, Plus, RefreshCw, Trash2, UserPlus, X } from "@/components/icons";
import Select from "@/components/select";
import Toast, { useNotify } from "@/components/toast";
import { leave } from "@/lib/sheet";
import { api } from "@/lib/api";

/*
  The people who can sign in to this self-hosted instance, and the projects each one has.
  Nothing is emailed: a new or reset password is shown here once, for the admin to pass on.
*/

type Grant = { id: string; project_id: string; project_name: string; environment_id: string; environment_name: string; permission: string };
type Member = { id: string; email: string; role: "admin" | "contributor"; grants: Grant[] };
type Project = { ID: string; Name: string };
type Environment = { ID: string; Name: string; Production: boolean };
type Revealed = { email: string; password: string; isNew: boolean };

const PERMISSIONS = [
  { value: "read", label: "Read: view and pull" },
  { value: "write", label: "Write: push and change" },
  { value: "manage", label: "Manage: also manage access" },
];

export default function UsersPage() {
  const [members, setMembers] = useState<Member[]>();
  const [projects, setProjects] = useState<Project[]>([]);
  const [adding, setAdding] = useState(false);
  const [granting, setGranting] = useState<Member>();
  const [revealed, setRevealed] = useState<Revealed>();
  const [error, setError] = useState("");
  const ask = useConfirmation();
  const notify = useNotify();
  const [loadError, setLoadError] = useState("");

  const load = useCallback(async () => {
    setLoadError("");
    try {
      const [users, list] = await Promise.all([api<Member[]>("/instance/users"), api<Project[]>("/projects")]);
      setMembers(users);
      setProjects(list);
    } catch (e) {
      setLoadError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    const id = requestAnimationFrame(() => void load());
    return () => cancelAnimationFrame(id);
  }, [load]);

  async function resetPassword(m: Member) {
    if (!await ask({
      title: `Reset the password for ${m.email}?`,
      description: "The current password will stop working. Share the new password privately.",
      action: "Reset password", tone: "warning",
    })) return;
    try {
      const reply = await api<{ email: string; password: string }>(`/instance/users/${m.id}/password`, { method: "POST" });
      setRevealed({ email: reply.email, password: reply.password, isNew: false });
    } catch (e) { setError((e as Error).message); }
  }
  async function remove(m: Member) {
    if (!await ask({
      title: `Remove ${m.email}?`,
      description: "They will be signed out on every device and lose access to all projects.",
      action: "Remove user",
    })) return;
    try {
      await api(`/instance/users/${m.id}`, { method: "DELETE" });
      notify(`Removed ${m.email}.`);
      await load();
    } catch (e) { setError((e as Error).message); }
  }
  async function revoke(m: Member, g: Grant) {
    if (!await ask({
      title: "Remove access?",
      description: `${m.email} will lose this grant for ${g.project_name}${g.environment_name ? " / " + g.environment_name : ""}.`,
      action: "Remove access",
    })) return;
    try {
      await api(`/projects/${g.project_id}/collaborators/${g.id}`, { method: "DELETE" });
      notify(`${m.email} no longer has ${g.project_name}${g.environment_name ? ` / ${g.environment_name}` : ""}.`);
      await load();
    } catch (e) { setError((e as Error).message); }
  }

  return <main className="product-page" id="main-content" tabIndex={-1}>
    <div className="page-title">
      <div>
        <span className="eyebrow">Instance</span>
        <h1>Users</h1>
        <p>Manage sign-in and project access for this instance.</p>
      </div>
      <button className="button primary" onClick={() => setAdding(true)}><UserPlus />Add person</button>
    </div>

    <section className="panel people-panel">
      {!members ? (loadError ? <div className="empty state-error" role="alert"><strong>Could not load users</strong><p>{loadError}</p><button type="button" className="button secondary" onClick={() => void load()}>Retry</button></div> : <Skeleton rows={4} />)
        : members.length === 0 ? <div className="data-table users-table"><div className="empty"><strong>No users yet</strong><p>Add the first person to give them sign-in access to this instance.</p><button type="button" className="button secondary" onClick={() => setAdding(true)}><UserPlus />Add person</button></div></div>
        : <PeopleSearch rows={members} fields={m => [m.email, m.role, ...m.grants.map(g => g.project_name)]}>
          {rows => <div className="data-table users-table">
          <div className="thead"><span>Person</span><span>Projects</span><span /></div>
          {rows.map((m) => <div className="trow" key={m.email}>
            <span className="user-cell">{m.email}<span className={`badge ${m.role === "admin" ? "success" : ""}`}>{m.role === "admin" ? "Admin" : "Contributor"}</span></span>
            <span className="grant-list">
              {m.role === "admin" ? <span className="muted">Every project</span>
                : m.grants.length === 0 ? <span className="muted">No projects yet</span>
                : m.grants.map((g) => <span className="grant-chip" key={g.id}>
                  {g.project_name}{g.environment_name ? ` / ${g.environment_name}` : ""} · {g.permission}
                  <button type="button" className="icon-btn" title="Take away" aria-label={`Take ${g.project_name} access from ${m.email}`} onClick={() => revoke(m, g)}><X /></button>
                </span>)}
            </span>
            <div className="cell-actions">
              {m.role !== "admin" && <button type="button" className="icon-btn" title="Grant project access" aria-label={`Give a project to ${m.email}`} onClick={() => setGranting(m)}><Plus /></button>}
              <button type="button" className="icon-btn" title="Reset password" aria-label={`New password for ${m.email}`} onClick={() => resetPassword(m)}><RefreshCw /></button>
              {m.role !== "admin" && <button type="button" className="icon-btn danger" title="Remove" aria-label={`Remove ${m.email}`} onClick={() => remove(m)}><Trash2 /></button>}
            </div>
          </div>)}
          </div>}
        </PeopleSearch>}
    </section>

    {adding && <AddPerson close={leave(() => setAdding(false))} onAdded={async (reply) => { setAdding(false); setRevealed({ ...reply, isNew: true }); await load(); }} />}
    {granting && <GiveAccess member={granting} projects={projects} close={leave(() => setGranting(undefined))}
      onGranted={async (g) => { setGranting(undefined); notify(`${granting.email} now has ${g.project_name}.`); await load(); }} />}
    {revealed && <PasswordReveal {...revealed} close={leave(() => setRevealed(undefined))} />}
    {error && <Toast kind="error" message={error} onClose={() => setError("")} />}
  </main>;
}

/*
  Dialog focus, following components/sheet.tsx: capture the trigger before
  commit-time autoFocus moves focus inside, trap Tab among the dialog's
  focusable descendants, and restore focus on close. A successor dialog
  (PasswordReveal after AddPerson) renders while the previous one still
  holds focus, so it inherits that dialog's trigger instead of the
  ephemeral element inside it.
*/
let lastDialogReturnFocus: HTMLElement | null = null;

function useDialogReturnFocus() {
  const [returnFocus] = useState<HTMLElement | null>(() => {
    if (typeof document === "undefined") return null;
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const inherited = active?.closest(".dialog-backdrop") ? lastDialogReturnFocus : null;
    const target = inherited?.isConnected ? inherited : active;
    if (!target || target === document.body) return null;
    lastDialogReturnFocus = target;
    return target;
  });
  const restoreFocus = useCallback(() => {
    const target = returnFocus?.isConnected ? returnFocus : lastDialogReturnFocus?.isConnected ? lastDialogReturnFocus : null;
    target?.focus({ preventScroll: true });
  }, [returnFocus]);
  useEffect(() => () => {
    // Success paths (AddPerson -> PasswordReveal, a granted access) unmount
    // without a close handler; reclaim focus only if it fell to <body>,
    // never steal it from a successor dialog's autoFocus.
    if (!document.activeElement || document.activeElement === document.body) restoreFocus();
  }, [restoreFocus]);
  return restoreFocus;
}

function trapTab(e: React.KeyboardEvent, container: HTMLElement | null) {
  if (e.key !== "Tab" || !container) return;
  const focusable = Array.from(container.querySelectorAll<HTMLElement>(
    'a[href], button:not([disabled]), input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
  )).filter((el) => el.tabIndex >= 0);
  if (!focusable.length) { e.preventDefault(); return; }
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (!container.contains(document.activeElement)) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus({ preventScroll: true });
  } else if (e.shiftKey && document.activeElement === first) {
    e.preventDefault(); last.focus({ preventScroll: true });
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault(); first.focus({ preventScroll: true });
  }
}

function Dialog({ title, sub, close, busy, error, submitLabel, submitDisabled, onSubmit, children }: {
  title: string; sub: string; close: () => void; busy: boolean; error: string; submitLabel: string; submitDisabled?: boolean;
  onSubmit: (form: FormData) => Promise<void>; children: React.ReactNode;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const restoreFocus = useDialogReturnFocus();
  const handleClose = () => { restoreFocus(); close(); };
  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>('input:not([type="hidden"]), textarea, select, .select-trigger')?.focus();
  }, []);
  return <div className="dialog-backdrop" onMouseDown={busy ? undefined : handleClose}>
    <form ref={formRef} className="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title"
      onMouseDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !busy && !formRef.current?.querySelector(".select-menu")) { e.preventDefault(); handleClose(); return; }
        trapTab(e, formRef.current);
      }}
      onSubmit={(e: FormEvent<HTMLFormElement>) => { e.preventDefault(); void onSubmit(new FormData(e.currentTarget)); }}>
      <header><h2 id="dialog-title">{title}</h2><button type="button" aria-label="Close" onClick={handleClose} disabled={busy}><X width={18} height={18} /></button></header>
      <p className="dialog-sub">{sub}</p>
      {children}
      {error && <p className="form-error">{error}</p>}
      <button className="button primary" disabled={busy || submitDisabled}>{busy && <span className="spinner" />}{busy ? "Saving..." : submitLabel}</button>
    </form>
  </div>;
}

function AddPerson({ close, onAdded }: { close: () => void; onAdded: (reply: { email: string; password: string }) => Promise<void> }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return <Dialog title="Add person" sub="They get a generated password, shown to you once. Give them projects afterwards."
    close={close} busy={busy} error={error} submitLabel="Add and show password"
    onSubmit={async () => {
      setBusy(true); setError("");
      try { await onAdded(await api("/instance/users", { method: "POST", body: JSON.stringify({ email }) })); }
      catch (e) { setBusy(false); setError((e as Error).message); }
    }}>
    <label>Email<input autoFocus required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="teammate@company.com" /></label>
  </Dialog>;
}

function GiveAccess({ member, projects, close, onGranted }: {
  member: Member; projects: Project[]; close: () => void; onGranted: (g: Grant) => Promise<void>;
}) {
  const [projectId, setProjectId] = useState(projects[0]?.ID ?? "");
  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [envId, setEnvId] = useState("");
  const [permission, setPermission] = useState("read");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [envLoading, setEnvLoading] = useState(true);
  const [envError, setEnvError] = useState("");
  const [envRetryKey, setEnvRetryKey] = useState(0);

  useEffect(() => {
    if (!projectId) return;
    let live = true;
    api<Environment[]>(`/projects/${projectId}/environments`).then((list) => {
      if (live) { setEnvironments(list); setEnvId(""); setEnvLoading(false); setEnvError(""); }
    }).catch(() => {
      if (live) { setEnvironments([]); setEnvId(""); setEnvLoading(false); setEnvError("Couldn't load environments for this project."); }
    });
    return () => { live = false; };
  }, [projectId, envRetryKey]);

  if (!projects.length) return <Dialog title="Give a project" sub="Create a project first, then give it to people here."
    close={close} busy={false} error="" submitLabel="Close" onSubmit={async () => close()}>{null}</Dialog>;

  return <Dialog title={`Give ${member.email} a project`} sub="All non-production environments, or one environment, production included."
    close={close} busy={busy} error={error} submitLabel="Give access" submitDisabled={envLoading || !!envError}
    onSubmit={async (form) => {
      if (envLoading || envError) return;
      setBusy(true); setError("");
      try {
        const grant = await api<Grant>(`/projects/${projectId}/collaborators`, {
          method: "POST", body: JSON.stringify({ user_id: member.id, permission, environment_id: envId, access_minutes: accessMinutes(form) }),
        });
        await onGranted(grant);
      } catch (e) { setBusy(false); setError((e as Error).message); }
    }}>
    <div className="field"><span>Project</span><Select ariaLabel="Project" value={projectId} onChange={(id) => { setProjectId(id); setEnvironments([]); setEnvId(""); setEnvLoading(true); setEnvError(""); }} options={projects.map((p) => ({ value: p.ID, label: p.Name }))} /></div>
    <div className="field"><span>Environment</span><Select ariaLabel="Environment" value={envId} onChange={setEnvId} disabled={envLoading || !!envError}
      options={[{ value: "", label: "All non-production" }, ...environments.map((e) => ({ value: e.ID, label: e.Production ? `${e.Name} (production)` : e.Name }))]} /></div>
    {envLoading && <p className="dialog-sub" role="status">Loading environments…</p>}
    {envError && <div className="env-load-error"><p className="form-error" role="alert">{envError}</p><button type="button" className="button secondary" onClick={() => { setEnvError(""); setEnvLoading(true); setEnvRetryKey((k) => k + 1); }}>Retry</button></div>}
    <div className="field"><span>Permission</span><Select ariaLabel="Permission" value={permission} onChange={setPermission} options={PERMISSIONS} /></div>
    <AccessExpiry hint="The timer starts when you give access." />
  </Dialog>;
}

function PasswordReveal({ email, password, isNew, close }: Revealed & { close: () => void }) {
  const [copied, setCopied] = useState(false);
  const notify = useNotify();
  const dialogRef = useRef<HTMLDivElement>(null);
  const restoreFocus = useDialogReturnFocus();
  const handleClose = () => { restoreFocus(); close(); };
  return <div className="dialog-backdrop" onMouseDown={handleClose}>
    <div ref={dialogRef} className="dialog" role="dialog" aria-modal="true" aria-labelledby="password-title"
      onMouseDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === "Escape") { e.preventDefault(); handleClose(); return; }
        trapTab(e, dialogRef.current);
      }}>
      <header><h2 id="password-title">{isNew ? `${email} can sign in` : `New password for ${email}`}</h2><button type="button" aria-label="Close" onClick={handleClose}><X width={18} height={18} /></button></header>
      <p className="dialog-sub">Give them this password yourself. It is shown only now; if it&rsquo;s lost, reset it again.</p>
      <div className="password-reveal">
        <KeyRound />
        <code>{password}</code>
        <button type="button" className="icon-btn" title="Copy" aria-label={copied ? "Password copied" : "Copy password"} onClick={async () => {
          try { await navigator.clipboard.writeText(password); setCopied(true); notify("Password copied"); }
          catch { setCopied(false); notify("Copy failed. Select the password and copy it manually.", "error"); }
        }}>{copied ? <Check /> : <Clipboard />}</button>
      </div>
      <p className="dialog-sub">They sign in at <strong>{typeof window === "undefined" ? "" : window.location.origin}/auth</strong> and can change it in Settings. From the CLI: <code>envi set-url</code> with this instance&rsquo;s API URL, then <code>envi auth</code>.</p>
      <button type="button" autoFocus className="button primary" onClick={handleClose}>Done</button>
    </div>
  </div>;
}
