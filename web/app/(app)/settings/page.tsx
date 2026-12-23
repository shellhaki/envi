import Link from "next/link";
import { ChevronRight, CreditCard, Users } from "lucide-react";
import SettingsSections from "./settings-sections";
import OperatorLink from "@/components/operator-link";
import { initials } from "@/lib/utils";
import { redirect } from "next/navigation";
import { ArrowLeft, LogOut, Mail, Palette, UserCog } from "@/components/icons";
import ApiKeys from "@/components/api-keys";
import Brand from "@/components/brand";
import ChangePassword from "@/components/change-password";
import LogoutButton from "@/components/logout-button";
import SecuritySettings from "@/components/security/security-settings";
import AgentTaskPreference from "@/components/security/agent-task-preference";
import { ThemePreference } from "@/components/theme-toggle";
import { needsSecuring } from "@/lib/secure-account";
import { account, instance } from "@/lib/server-api";

// Settings: one card per area (account, security, API keys, appearance, this device). Keep private inputs out of the page until requested.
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
          <div className="settings-title">
            <h1>Settings</h1>
            <p>Your account on {selfHosted ? "this Envi instance" : "Envi Cloud"}.</p>
          </div>

          <SettingsSections panels={{
          account: <section className="settings-card">
            <div className="settings-identity">
              <span aria-hidden="true">{initials(user.Email)}</span>
              <div><h2>{user.Email.split("@")[0]}</h2><p>{selfHosted ? "Self-hosted" : "Envi Cloud"}</p></div>
            </div>
            <div className="settings-rows">
              <div className="settings-row">
                <span className="settings-row-icon"><Mail /></span>
                <span className="settings-row-text"><strong>Email address</strong><small>{user.Email}</small></span>
                <span className="settings-row-action">{user.Role === "admin" && <span className="badge selected">Admin</span>}</span>
              </div>
              {server.billing && <Link href="/dashboard/billing" className="settings-row">
                <span className="settings-row-icon"><CreditCard /></span>
                <span className="settings-row-text"><strong>Billing</strong><small>Manage your plan, payment method and invoices.</small></span>
                <ChevronRight aria-hidden="true" />
              </Link>}
              {user.Role === "admin" && <Link href="/dashboard/users" className="settings-row">
                <span className="settings-row-icon"><Users /></span>
                <span className="settings-row-text"><strong>Users</strong><small>Manage accounts and project access on this instance.</small></span>
                <ChevronRight aria-hidden="true" />
              </Link>}
              <OperatorLink />
            </div>
          </section>,

          security: <section className="settings-card">
            <div className="settings-card-head"><h2>Security</h2></div>
            {selfHosted
              ? <ChangePassword />
              : <SecuritySettings twoFactor={user.TwoFactor} rememberDevices={user.RememberDevices} keyInSession={user.KeyInSession} />}
          </section>,

          "api-keys": <section className="settings-card">
            <div className="settings-card-head"><h2>API keys</h2><p>For scripts and tools that act as you. Service tokens for CI and one-environment access live on each project.</p></div>
            <div className="settings-card-body"><ApiKeys /></div>
          </section>,

          "agents": <section className="settings-card">
            <div className="settings-card-head"><h2>Agents</h2></div>
            <div className="settings-rows">
              <Link href="/dashboard/agents?scope=workspace" className="settings-row">
                <span className="settings-row-icon"><UserCog /></span>
                <span className="settings-row-text"><strong>All agents</strong><small>Manage shared agents and reconnect agents without a project.</small></span>
                <ChevronRight aria-hidden="true" />
              </Link>
              <div className="settings-row">
                <span className="settings-row-icon"><UserCog /></span>
                <span className="settings-row-text"><strong>Allow tasks to use new secrets</strong>
                  <small id="agent-task-note">When you fill a request, the agent’s current session can use the value in tasks allowed by the project. Turn this off to approve each value separately. Existing approvals stay unchanged.</small>
                </span>
                <span className="settings-row-action"><AgentTaskPreference initial={user.AutoApproveAgentTasks} /></span>
              </div>
            </div>
          </section>,

          "appearance": <section className="settings-card">
            <div className="settings-card-head"><h2>Appearance</h2></div>
            <div className="settings-rows">
              <div className="settings-row">
                <span className="settings-row-icon"><Palette /></span>
                <span className="settings-row-text"><strong>Theme</strong><small>System follows your device. Your choice is saved in this browser.</small></span>
                <ThemePreference />
              </div>
            </div>
          </section>,

          "device": <section className="settings-card">
            <div className="settings-card-head"><h2>This device</h2></div>
            <div className="settings-rows">
              <div className="settings-row">
                <span className="settings-row-icon"><LogOut /></span>
                <span className="settings-row-text"><strong>Sign out</strong><small>Ends this browser&apos;s session. Your other devices stay signed in.</small></span>
                <span className="settings-row-action settings-signout"><LogoutButton /></span>
              </div>
            </div>
          </section>,
          }} />
        </div>
      </main>
    </div>
  );
}
