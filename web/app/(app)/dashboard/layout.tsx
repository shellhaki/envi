import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import Brand from "@/components/brand";
import LogoutButton from "@/components/logout-button";
import OperatorLink from "@/components/operator-link";
import SidebarNav from "@/components/sidebar-nav";
import SidebarToggle from "@/components/sidebar-toggle";
import { account, firstName, instance } from "@/lib/server-api";
import { needsSecuring } from "@/lib/secure-account";
import { initials } from "@/lib/utils";
import Workspace from "./workspace";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const [user, server] = await Promise.all([account(), instance()]);
  if (!user) redirect("/auth");
  // New sign-ups finish the welcome screen (install the CLI) before they
  // see the workspace.
  if (!user.Onboarded) redirect("/welcome");
  if (needsSecuring(user, server)) redirect("/secure-account");
  const admin = user.Role === "admin";
  const operator = <OperatorLink />;
  return (
    <div className="product-shell">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <aside className="product-sidebar">
        <div className="sidebar-head">
          <Brand />
          <Image className="brand-mark" src="/envi-icon.png" alt="" width={30} height={30} />
        </div>
        <SidebarNav billing={server.billing} admin={admin}>
          {operator}
        </SidebarNav>
        <div className="sidebar-foot">
          <Link className="user-chip" href="/settings" title={user.Email}>
            <span className="avatar">{initials(user.Email)}</span>
            <span className="user-meta"><strong>{firstName(user.Email)}</strong><small>{user.Email}</small></span>
          </Link>
          <LogoutButton />
        </div>
        <SidebarToggle />
      </aside>
      <div className="product-main">
        {/* No main here: Workspace renders the single main landmark (and
            carries #main-content) on its routes, and billing/users render
            their own — exactly one main per route. Pages render nothing;
            Workspace reads the path and persists across them. */}
        <Workspace name={firstName(user.Email)} instance={server.sign_in === "password"} admin={admin}
          navigation={<SidebarNav mobile billing={server.billing} admin={admin}>{operator}</SidebarNav>}
          accountControls={<span className="topbar-account">
            <Link className="user-chip" href="/settings" title={user.Email} aria-label="Account settings"><span className="avatar" aria-hidden="true">{initials(user.Email)}</span></Link>
            <LogoutButton />
          </span>}>
          {children}
        </Workspace>
      </div>
    </div>
  );
}
