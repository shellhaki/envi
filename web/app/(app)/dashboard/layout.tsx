import "./studio.css";
import "./experiment.css";
import { redirect } from "next/navigation";
import ProfileMenu from "@/components/profile-menu";
import OperatorLink from "@/components/operator-link";
import SidebarNav from "@/components/sidebar-nav";
import { accountStatus, displayName, instance } from "@/lib/server-api";
import { needsSecuring } from "@/lib/secure-account";
import { initials } from "@/lib/utils";
import Workspace from "./workspace";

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
  const profile = { name: displayName(user), email: user.Email, initials: initials(displayName(user)), picture: user.Picture };
  const footer = <ProfileMenu {...profile} />;
  return (
    <Workspace billing={server.billing} myOrg={user.OrganizationID} {...profile} instance={server.sign_in === "password"} admin={admin} staging={process.env.ENVI_ENVIRONMENT === "staging"}
      navigation={<SidebarNav mobile footer={footer} billing={server.billing} admin={admin}>{operator}</SidebarNav>}>
      {children}
    </Workspace>
  );
}
