"use client";
import { navigateWorkspace } from "@/lib/workspace-navigation";
import NavIndicator from "@/components/nav-indicator";
import Link, { useLinkStatus } from "next/link";
import { Fragment, useContext, memo, useMemo } from "react";
import { usePathname } from "next/navigation";
import MobileSidebar from "./mobile-sidebar";
import { Activity, CreditCard, Folder, KeyRound, Layers, LayoutDashboard, ScrollText, UserCog, Users } from "lucide-react";
import { ProjectNavigation, ProjectSwitcher } from "./project-navigation";

const items = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/dashboard/projects", label: "Projects", icon: Folder },
  { href: "/dashboard/integrations", label: "Integrations", icon: Layers },
  { href: "/dashboard/secrets", label: "Secrets", icon: KeyRound },
  { href: "/dashboard/sharing", label: "Access", icon: Users },
  { href: "/dashboard/activity", label: "Audit log", icon: ScrollText },
  { href: "/dashboard/insights", label: "Insights", icon: Activity },
  { href: "/dashboard/agents", label: "Agents", icon: UserCog },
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
      <span className="sidebar-label">Workspace</span>
      {shown.map((item) => {
        // "/dashboard" must match exactly; the rest match their subtree.
        const active = item.href === "/dashboard" ? pathname === item.href : pathname.startsWith(item.href);
        return <Fragment key={item.href}>
          {item.href === "/dashboard/secrets" && <><span className="sidebar-label">Project</span><ProjectSwitcher/></>}
          {(item.href === "/dashboard/billing" || (!billing && item.href === "/dashboard/users")) && <span className="sidebar-label">Administration</span>}
          {scope && (!scope.id || scope.error) && ["Secrets","Access","Audit log","Insights","Agents"].includes(item.label)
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
