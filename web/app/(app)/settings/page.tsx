import Sections from "./sections";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "@/components/icons";
import ApiKeys from "@/components/api-keys";
import Brand from "@/components/brand";
import ChangePassword from "@/components/change-password";
import LogoutButton from "@/components/logout-button";
import SecuritySettings from "@/components/security/security-settings";
import AgentTaskPreference from "@/components/security/agent-task-preference";
import { ThemePreference } from "@/components/theme-toggle";
import { needsSecuring } from "@/lib/secure-account";
import { account, instance } from "@/lib/server-api";

export default async function SettingsPage() {
  const [user, server] = await Promise.all([account(), instance()]);
  if (!user) redirect("/auth");
  if (!user.Onboarded) redirect("/welcome");
  if (needsSecuring(user, server)) redirect("/secure-account");
  const selfHosted = server.sign_in === "password";
  return (
    <div className="settings-page">
      <header>
        <Brand />
        <Link className="button ghost" href="/dashboard"><ArrowLeft />Dashboard</Link>
      </header>
      <main>
        <div className="settings-content">
          <div className="settings-title"><h1>Settings</h1></div>

          <Sections>
          <section className="settings-card settings-rows">
            <div className="settings-row">
              <span className="settings-row-text"><strong>Email address</strong><small>{user.Email}</small></span>
              {user.Role === "admin" && <span className="settings-row-action"><span className="badge">Admin</span></span>}
            </div>
            <div className="settings-row">
              <span className="settings-row-text"><strong>Theme</strong></span>
              <ThemePreference />
            </div>
            <div className="settings-row">
              <span className="settings-row-text"><strong>Sign out</strong><small>Your other devices stay signed in.</small></span>
              <span className="settings-row-action settings-signout"><LogoutButton /></span>
            </div>
          </section>

          <section className="settings-card">
            {selfHosted
              ? <ChangePassword />
              : <SecuritySettings twoFactor={user.TwoFactor} rememberDevices={user.RememberDevices} keyInSession={user.KeyInSession} />}
          </section>

          <section className="settings-card settings-card-body"><ApiKeys /></section>

          <section className="settings-card settings-rows">
            <div className="settings-row">
              <span className="settings-row-text"><strong>Allow tasks to use new secrets</strong>
                <small id="agent-task-note">When you fill a request, tasks the project allows can use the value right away. Turn this off to approve each value separately. Existing approvals stay unchanged.</small>
              </span>
              <span className="settings-row-action"><AgentTaskPreference initial={user.AutoApproveAgentTasks} /></span>
            </div>
          </section>
          </Sections>
        </div>
      </main>
    </div>
  );
}
