"use client";
import { navigateWorkspace } from "@/lib/workspace-navigation";
import NavIndicator from "@/components/nav-indicator";
import Link, { useLinkStatus } from "next/link";
import { Fragment, useContext, memo, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import MobileSidebar from "./mobile-sidebar";
import { Activity, Bot, Check, ChevronDown, CreditCard, Folder, KeyRound, Layers, LayoutDashboard, Plus, ScrollText, Users } from "lucide-react";
import { ProjectNavigation } from "./project-navigation";

// One destination, one home. On desktop the icon rail carries the product
// areas (Overview, Projects, Secrets, Agents, Integrations, Audit log) and
// the horizontal project menu carries Secrets/Access/Audit log/Insights, so
// the sidebar only holds what neither has: the project list itself and
// administration. The mobile drawer has no rail, so it lists everything,
// grouped. Agents is a bot, Users is people — never the same glyph.
const items = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard, group: "Workspace" },
  { href: "/dashboard/projects", label: "Projects", icon: Folder, group: "Workspace" },
  { href: "/dashboard/integrations", label: "Integrations", icon: Layers, group: "Workspace" },
  { href: "/dashboard/agents?scope=workspace", label: "Agents", icon: Bot, group: "Workspace" },
  { href: "/dashboard/secrets", label: "Secrets", icon: KeyRound, group: "Project" },
  { href: "/dashboard/sharing", label: "Access", icon: Users, group: "Project" },
  { href: "/dashboard/activity", label: "Audit log", icon: ScrollText, group: "Project" },
  { href: "/dashboard/insights", label: "Insights", icon: Activity, group: "Project" },
  { href: "/dashboard/billing", label: "Billing", icon: CreditCard, group: "Administration" },
];

type NavItem = { href: string; label: string; icon: typeof LayoutDashboard; group: string };
export type NavGroup = { label: string | null; items: NavItem[] };

// billing is false on a server with no billing; admin adds the Users page of
// a self-hosted instance. Empty groups are omitted entirely, so no group
// label ever stands alone.
export function navGroups({ billing, admin, mobile }: { billing: boolean; admin: boolean; mobile: boolean }): NavGroup[] {
  const shown = [
    ...items.filter((item) => billing || item.href !== "/dashboard/billing"),
    ...(admin ? [{ href: "/dashboard/users", label: "Users", icon: Users, group: "Administration" }] : []),
  ];
  if (!mobile) {
    const administration = shown.filter((item) => item.group === "Administration");
    return [
      { label: null, items: shown.filter((item) => item.href === "/dashboard/projects") },
      ...(administration.length ? [{ label: "Administration", items: administration }] : []),
    ];
  }
  return ["Workspace", "Project", "Administration"]
    .map((label) => ({ label, items: shown.filter((item) => item.group === label) }))
    .filter((group) => group.items.length > 0);
}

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
          {/* No "+ New project" row here: the sidebar's New project button
              above is the one place that action lives. */}
        </div>
      </div>
    </div>
  );
}

export default function SidebarNav({ billing = true, admin = false, mobile = false, footer, children }: { mobile?: boolean; footer?: React.ReactNode; billing?: boolean; admin?: boolean; children?: React.ReactNode }) {
  const pathname = usePathname();
  const groups = useMemo(() => navGroups({ billing, admin, mobile }), [billing, admin, mobile]);
  const scope = useContext(ProjectNavigation);
  const links = (
    <>
      {scope?.create && <button type="button" className="side-connect" onClick={() => { document.querySelector<HTMLDialogElement>("#workspace-navigation[open]")?.close(); scope.create?.(); }}><Plus aria-hidden="true" />New project</button>}
      {groups.map((group) => (
        <Fragment key={group.label ?? "projects"}>
          {group.label && <span className="sidebar-label">{group.label}</span>}
          {group.items.map((item) => {
            // "/dashboard" must match exactly; the rest match their subtree.
            const active = item.href === "/dashboard" ? pathname === item.href : pathname.startsWith(item.href.split("?")[0]);
            return item.href === "/dashboard/projects"
              ? <ProjectsNav key={item.href} active={active} />
              : scope && (!scope.id || scope.error) && item.group === "Project"
                ? <Link key={item.href} href="/dashboard/projects" title="Select a project" aria-label={item.label + " — Select a project"}><item.icon aria-hidden="true"/><span className="nav-label">{item.label}</span></Link>
                : <NavRow key={item.href} item={item} active={active} />;
          })}
        </Fragment>
      ))}
      {/* Server-rendered, and absent entirely for anyone who is not an
          operator — see components/operator-link.tsx. It lands under
          Administration; it carries no group label of its own. */}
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
