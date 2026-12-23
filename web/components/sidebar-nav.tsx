"use client";
import { navigateWorkspace } from "@/lib/workspace-navigation";
import NavIndicator from "@/components/nav-indicator";
import Link, { useLinkStatus } from "next/link";
import { memo } from "react";
import { usePathname } from "next/navigation";
import MobileSidebar from "./mobile-sidebar";
import { Folder, Layers, LayoutDashboard } from "lucide-react";
import { isProjectView } from "@/lib/workspace-navigation";

const items = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/dashboard/projects", label: "Projects", icon: Folder },
  { href: "/dashboard/integrations", label: "Integrations", icon: Layers },
];

type NavItem = { href: string; label: string; icon: typeof LayoutDashboard };

function PendingLink() {
  const { pending } = useLinkStatus();
  return pending ? <span className="nav-pending" role="status" aria-label="Opening page" /> : null;
}

// Memoized so a route change re-renders only the rows whose active flag
// flips; the item objects are stable across renders.
const NavRow = memo(function NavRow({ item, active }: { item: NavItem; active: boolean }) {
  const { href, label, icon: Icon } = item;
  return (
    <Link href={href} onNavigate={event => navigateWorkspace(href, event)} className={active ? "active" : undefined} aria-current={active ? "page" : undefined} title={label} aria-label={label}>
      <Icon aria-hidden="true" />
      <span className="nav-label">{label}</span><PendingLink />
    </Link>
  );
});

export default function SidebarNav({ mobile, footer }: { mobile?: boolean; footer?: React.ReactNode }) {
  const path = usePathname();
  const links = items.map(item => (
    <NavRow key={item.href} item={item} active={path === item.href ||
      (item.href === "/dashboard/projects" && isProjectView(path))} />
  ));
  if (mobile) return <MobileSidebar><nav aria-label="Workspace">{links}</nav>{footer}</MobileSidebar>;
  return <nav className="sidebar-nav" aria-label="Workspace"><NavIndicator />{links}</nav>;
}
