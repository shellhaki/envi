"use client";
import { navigateWorkspace } from "@/lib/workspace-navigation";
import NavIndicator from "@/components/nav-indicator";
import Link, { useLinkStatus } from "next/link";
import { Fragment, useContext, memo, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import MobileSidebar from "./mobile-sidebar";
import { Activity, Check, ChevronDown, CreditCard, Folder, KeyRound, Layers, LayoutDashboard, Plus, ScrollText, UserCog, Users } from "lucide-react";
import { ProjectNavigation } from "./project-navigation";

const items = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/dashboard/projects", label: "Projects", icon: Folder },
  { href: "/dashboard/integrations", label: "Integrations", icon: Layers },
  { href: "/dashboard/secrets", label: "Secrets", icon: KeyRound },
  { href: "/dashboard/sharing", label: "Access", icon: Users },
  { href: "/dashboard/activity", label: "Audit log", icon: ScrollText },
  { href: "/dashboard/insights", label: "Insights", icon: Activity },
  { href: "/dashboard/agents?scope=workspace", label: "Agents", icon: UserCog },
  { href: "/dashboard/billing", label: "Billing", icon: CreditCard },
];

type NavItem = { href: string; label: string; icon: typeof LayoutDashboard };

function PendingLink() {
  const { pending } = useLinkStatus();
  return pending ? <span className="nav-pending" role="status" aria-label="Opening page" /> : null;
}

// Memoized so a route change re-renders only the rows whose active flag
// flips; the item objects are stable across renders (see `shown` below).
const NavRow = memo(function NavRow({ item, active }: { item: NavItem; active: boolean }) {
  const { href, label, icon: Icon } = item;
  return (
    <Link href={href} onNavigate={event => navigateWorkspace(href, event)} className={active ? "active" : undefined} aria-current={active ? "page" : undefined} title={label} aria-label={label}>
      <Icon aria-hidden="true" />
      <span className="nav-label">{label}</span><PendingLink />
    </Link>
  );
});


// Projects expands in place to every project; the label still opens the
// Projects page, the chevron only toggles the list.
function ProjectsNav({ active }: { active: boolean }) {
  const scope = useContext(ProjectNavigation);
  const pathname = usePathname();
  const [open, setOpen] = useState(pathname.startsWith("/dashboard/projects") || pathname.startsWith("/dashboard/secrets"));
  if (!scope) return <NavRow item={items[1]} active={active} />;
  return (
    <div className="nav-projects">
      <div className="nav-projects-row">
        <Link href="/dashboard/projects" onNavigate={event => navigateWorkspace("/dashboard/projects", event)} className={active ? "active" : undefined} aria-current={active ? "page" : undefined} title="Projects" aria-label="Projects">
          <Folder aria-hidden="true" />
          <span className="nav-label">Projects</span>
          {scope.options.length > 0 && <span className="nav-projects-count">{scope.options.length}</span>}
          <PendingLink />
        </Link>
        <button type="button" className="nav-projects-toggle" aria-expanded={open} aria-controls="nav-projects-list" aria-label={open ? "Hide projects" : "Show projects"} onClick={() => setOpen(!open)}>
          <ChevronDown aria-hidden="true" />
        </button>
      </div>
      <div id="nav-projects-list" className="nav-projects-list" data-open={open} aria-hidden={!open}>
        <div className="nav-projects-inner">
          {scope.error ? (
            <button type="button" className="nav-project-item" onClick={scope.refresh}>Retry projects</button>
          ) : scope.loading ? (
            <span className="nav-project-item nav-project-muted">Loading projects…</span>
          ) : scope.options.length === 0 ? (
            <span className="nav-project-item nav-project-muted">No projects yet</span>
          ) : (
            scope.options.map((option) => (
              <Link key={option.value} href="/dashboard/secrets" tabIndex={open ? undefined : -1}
                className={"nav-project-item" + (scope.id === option.value ? " active" : "")}
                aria-current={scope.id === option.value ? "true" : undefined}
                title={option.label}
                onClick={() => { scope.select(option.value); document.querySelector<HTMLDialogElement>("#workspace-navigation[open]")?.close(); }}>
                <span className="nav-project-dot" aria-hidden="true" />
                <span className="nav-project-name">{option.label}</span>
                {scope.id === option.value && <Check aria-hidden="true" />}
              </Link>
            ))
          )}
          {scope.create && (
            <button type="button" className="nav-project-item nav-project-new" tabIndex={open ? undefined : -1}
              onClick={() => { document.querySelector<HTMLDialogElement>("#workspace-navigation[open]")?.close(); scope.create?.(); }}>
              <Plus aria-hidden="true" /> New project
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// billing is false on a server with no billing; admin adds the Users page of a self-hosted instance.
export default function SidebarNav({ billing = true, admin = false, mobile = false, footer, children }: { mobile?: boolean; footer?: React.ReactNode; billing?: boolean; admin?: boolean; children?: React.ReactNode }) {
  const pathname = usePathname();
  const shown = useMemo(
    () => [
      ...(billing ? items : items.filter((item) => item.href !== "/dashboard/billing")),
      ...(admin ? [{ href: "/dashboard/users", label: "Users", icon: UserCog }] : []),
    ],
    [billing, admin],
  );
  const scope = useContext(ProjectNavigation);
  const links = (
    <>
      {scope?.create && <button type="button" className="side-connect" onClick={() => { document.querySelector<HTMLDialogElement>("#workspace-navigation[open]")?.close(); scope.create?.(); }}><Plus aria-hidden="true" />New project</button>}
      <span className="sidebar-label">Workspace</span>
      {shown.map((item) => {
        // "/dashboard" must match exactly; the rest match their subtree.
        const active = item.href === "/dashboard" ? pathname === item.href : pathname.startsWith(item.href.split("?")[0]);
        return <Fragment key={item.href}>
          {(item.href === "/dashboard/billing" || (!billing && item.href === "/dashboard/users")) && <span className="sidebar-label">Administration</span>}
          {item.href === "/dashboard/projects"
            ? <ProjectsNav active={active} />
            : scope && (!scope.id || scope.error) && ["Secrets","Access","Audit log","Insights"].includes(item.label)
              ? <Link href="/dashboard/projects" title="Select a project" aria-label={item.label + " — Select a project"}><item.icon aria-hidden="true"/><span className="nav-label">{item.label}</span></Link>
              : <NavRow item={item} active={active} />}
        </Fragment>;
      })}
      {/* Server-rendered, and absent entirely for anyone who is not an
          operator — see components/operator-link.tsx. */}
      {children}
    </>
  );
  if (mobile) return <MobileSidebar><nav aria-label="Workspace">{links}</nav>{footer}</MobileSidebar>;
  return <nav className="sidebar-nav" aria-label="Workspace"><NavIndicator />{links}</nav>;
}

// The operator link (components/operator-link.tsx, server-rendered) needs the
// same current-page treatment as the items above, which takes the pathname —
// client state. This wrapper lives here because this module is already a
// client component; the server component renders the icon and label into it.
export function OperatorNavLink({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const active = pathname === "/admin" || pathname.startsWith("/admin/");
  return (
    <Link href="/admin" className={active ? "active" : undefined} aria-current={active ? "page" : undefined} aria-label="Instance">
      {children}
    </Link>
  );
}
