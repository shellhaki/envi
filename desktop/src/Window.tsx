// The main window: a sidebar of pages, the chosen page, and the command menu.
import { listen } from "@tauri-apps/api/event";
import { Activity, ArrowLeftRight, Check, ChevronsUpDown, CreditCard, FolderPlus, Gauge, KeyRound, LayoutGrid, Search, Settings, Shield, Ticket, Users } from "lucide-react";
import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { AppProvider, Page, useApp, useIntent } from "./app";
import Palette from "./Palette";
import { ActivityPage } from "./pages/Activity";
import { AdminPage } from "./pages/Admin";
import { BillingPage } from "./pages/Billing";
import { ComparePage } from "./pages/Compare";
import { OverviewPage } from "./pages/Overview";
import { NewProjectSheet } from "./pages/Projects";
import { SecretsPage } from "./pages/Secrets";
import { SettingsPage } from "./pages/Settings";
import { SharingPage } from "./pages/Sharing";
import { TokensPage } from "./pages/Tokens";
import { UsersPage } from "./pages/Users";
import { SignIn, SyncIndicator, useAccount, useBackgroundChecks } from "./shared";
import { Kbd, Mark, Toasts, useToast } from "./ui";
import { UpdateReady, useUpdates } from "./update";

export default function Window() {
  const { status, error, reload } = useAccount();
  return (
    <Toasts>
      <div className="titlebar" data-tauri-drag-region />
      {!status ? <div className="center">{error ? <p className="error-text">{error}</p> : <span className="spinner" />}</div>
        : !status.signed_in || !status.me ? <div className="signin-window"><SignIn /></div>
        : <AppProvider me={status.me} apiUrl={status.api_url} signedOut={reload}><Shell /></AppProvider>}
    </Toasts>
  );
}

type NavItem = { page: Page; label: string; icon: ReactNode; keys?: string; show?: boolean };

function Shell() {
  const app = useApp();
  const [palette, setPalette] = useState(false);
  const [newProject, setNewProject] = useState(false);
  useIntent("new-project", () => setNewProject(true));
  useBackgroundChecks();
  const toast = useToast();
  const updates = useUpdates(useCallback((text: string, error?: boolean) => toast(text, { error }), [toast]));

  const nav: NavItem[] = [
    { page: "overview", label: "Overview", icon: <LayoutGrid />, keys: "1" },
    { page: "secrets", label: "Secrets", icon: <KeyRound />, keys: "2" },
    { page: "compare", label: "Compare", icon: <ArrowLeftRight />, keys: "3" },
    { page: "sharing", label: "Sharing", icon: <Users />, keys: "4" },
    { page: "tokens", label: "Service tokens", icon: <Ticket />, keys: "5" },
    { page: "activity", label: "Activity", icon: <Activity />, keys: "6" },
  ];
  const account: NavItem[] = [
    { page: "settings", label: "Settings", icon: <Settings />, keys: "," },
    { page: "billing", label: "Billing", icon: <CreditCard />, show: !app.selfHosted && !!app.instance?.billing },
    { page: "users", label: "Users", icon: <Shield />, show: app.selfHosted && app.isAdmin },
    { page: "admin", label: "Admin", icon: <Gauge />, show: !!app.who },
  ];

  // The menu bar at the top of the screen sends "go:page" and "do:thing".
  useEffect(() => {
    const off = listen<string>("menu", (e) => {
      const [kind, name] = e.payload.split(":");
      if (kind === "go") app.go(name as Page);
      else if (name === "palette") setPalette((p) => !p);
      else if (name === "new-project") setNewProject(true);
      else if (name === "check-update") updates.look(false);
      else if (name === "reload") { app.reloadProjects(); app.reloadEnvs(); app.reloadSnap(); }
      else {
        if (["new-secret", "import", "copy-env", "find"].includes(name) && app.page !== "secrets") app.go("secrets");
        app.ask(name);
      }
    });
    return () => { off.then((f) => f()); };
  }, [app.go, app.ask, app.page, app.reloadProjects, app.reloadEnvs, app.reloadSnap, updates.look]);

  const PageView = {
    overview: OverviewPage, secrets: SecretsPage, compare: ComparePage, sharing: SharingPage, tokens: TokensPage,
    activity: ActivityPage, settings: SettingsPage, billing: BillingPage, users: UsersPage, admin: AdminPage,
  }[app.page] ?? SecretsPage;

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="sidebar-top" data-tauri-drag-region><SyncIndicator /></div>
        <ProjectSwitcher onNew={() => setNewProject(true)} />
        <button className="search-button" onClick={() => setPalette(true)}>
          <Search /><span>Search or jump to</span><Kbd>⌘K</Kbd>
        </button>
        <nav className="nav" aria-label="Pages">
          {nav.map((n) => <NavButton key={n.page} item={n} />)}
          <span className="nav-label">Account</span>
          {account.filter((n) => n.show !== false).map((n) => <NavButton key={n.page} item={n} />)}
        </nav>
        <UpdateReady version={updates.ready} busy={updates.busy} restart={updates.restart} />
        <div className="sidebar-foot">
          <span className="avatar">{app.me.Email.slice(0, 2).toUpperCase()}</span>
          <span className="who" title={app.me.Email}>{app.me.Email}</span>
        </div>
      </aside>
      <main className="main">
        <PageView />
      </main>
      {palette && <Palette close={() => setPalette(false)} newProject={() => setNewProject(true)} />}
      {newProject && <NewProjectSheet close={() => setNewProject(false)} />}
    </div>
  );
}

function NavButton({ item }: { item: NavItem }) {
  const { page, go } = useApp();
  return (
    <button className={"nav-item" + (page === item.page ? " active" : "")} aria-current={page === item.page ? "page" : undefined} onClick={() => go(item.page)}>
      {item.icon}<span>{item.label}</span>{item.keys && <Kbd>⌘{item.keys}</Kbd>}
    </button>
  );
}

// The project in use, and a list to switch to another or start a new one.
function ProjectSwitcher({ onNew }: { onNew: () => void }) {
  const { projects, project, pickProject, canCreateProject } = useApp();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const close = useCallback((e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); }, []);
  useEffect(() => {
    if (!open) return;
    addEventListener("mousedown", close);
    return () => removeEventListener("mousedown", close);
  }, [open, close]);

  return (
    <div className="switcher" ref={box}>
      <button className="switcher-button" aria-expanded={open} aria-haspopup="listbox" onClick={() => setOpen(!open)}>
        <span className="switcher-mark"><Mark size={16} /></span>
        <span className="switcher-name">{project?.Name ?? (projects ? "No projects" : "Loading…")}</span>
        <ChevronsUpDown />
      </button>
      {open && <div className="menu switcher-menu" role="listbox" aria-label="Projects">
        <span className="menu-label">Projects</span>
        {projects?.map((p) => (
          <button key={p.ID} role="option" aria-selected={p.ID === project?.ID} onClick={() => { pickProject(p.ID); setOpen(false); }}>
            <span className="grow">{p.Name}</span>{p.ID === project?.ID && <Check />}
          </button>
        ))}
        {canCreateProject && <>
          <hr />
          <button onClick={() => { setOpen(false); onNew(); }}><FolderPlus />New project<Kbd>⇧⌘N</Kbd></button>
        </>}
      </div>}
    </div>
  );
}
