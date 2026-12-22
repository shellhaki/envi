import "./studio.css";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import Brand from "@/components/brand";
import LogoutButton from "@/components/logout-button";
import OperatorLink from "@/components/operator-link";
import SidebarNav from "@/components/sidebar-nav";
import SidebarToggle from "@/components/sidebar-toggle";
import { accountStatus, firstName, instance } from "@/lib/server-api";
import { needsSecuring } from "@/lib/secure-account";
import { initials } from "@/lib/utils";
import Workspace from "./workspace";
import { Settings } from "lucide-react";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const [user, server] = await Promise.all([accountStatus(), instance()]);
  if (user === "unavailable") return (
    <main className="auth-form" style={{ maxWidth: 440, margin: "18vh auto", padding: 24 }}>
      <h1>Couldn’t load your account</h1>
      <p role="alert">Envi couldn’t check your session. Retry without entering another code.</p>
      <form method="get" action="/dashboard"><button className="button accent">Retry</button></form>
    </main>
  );
  if (!user) redirect("/auth");
  // New sign-ups finish the welcome screen (install the CLI) before they
  // see the workspace.
  if (!user.Onboarded) redirect("/welcome");
  if (needsSecuring(user, server)) redirect("/secure-account");
  const admin = user.Role === "admin";
  const operator = <OperatorLink />;
  const footer = <div className="sidebar-foot">
    <Link className="user-chip" href="/settings" title={user.Email}>
      <span className="avatar">{initials(user.Email)}</span>
      <span className="user-meta"><strong>{firstName(user.Email)}</strong><small>{user.Email}</small></span>
    </Link>
    <Link className="sidebar-foot-action" href="/settings" aria-label="Settings" title="Settings">
      <Settings aria-hidden="true" />
    </Link>
    <LogoutButton />
  </div>;
  return (
    <Workspace myOrg={user.OrganizationID} name={firstName(user.Email)} instance={server.sign_in === "password"} admin={admin}
      sidebar={<aside className="product-sidebar">
        <div className="sidebar-head">
          <Brand />
          <Image className="brand-mark" src="/envi-icon.png" alt="" width={30} height={30} />
        </div>
        <SidebarNav billing={server.billing} admin={admin}>
          {operator}
        </SidebarNav>
        {footer}
        <SidebarToggle />
      </aside>}
      navigation={<SidebarNav mobile footer={footer} billing={server.billing} admin={admin}>{operator}</SidebarNav>}>
      {children}
    </Workspace>
  );
}
