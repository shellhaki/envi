import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, LogOut, Mail, Palette } from "@/components/icons";
import ApiKeys from "@/components/api-keys";
import Brand from "@/components/brand";
import ChangePassword from "@/components/change-password";
import LogoutButton from "@/components/logout-button";
import SecuritySettings from "@/components/security/security-settings";
import ThemeToggle from "@/components/theme-toggle";
import { needsSecuring } from "@/lib/secure-account";
import { account, instance } from "@/lib/server-api";

// Settings: one card per area (account, security, API keys, appearance, this device). Rows say where
// things stand; anything that takes more than a click opens in a side sheet.
export default async function SettingsPage() {
  const [user, server] = await Promise.all([account(), instance()]);
  if (!user) redirect("/auth");
  if (!user.Onboarded) redirect("/welcome");
  if (needsSecuring(user, server)) redirect("/secure-account");
  const selfHosted = server.sign_in === "password";
  const sections = [["account", "Account"], ["security", "Security"], ["api-keys", "API keys"], ["appearance", "Appearance"], ["device", "This device"]];
  return (
    <div className="settings-page">
      <header>
        <Brand />
        <Link className="button ghost" href="/dashboard"><ArrowLeft />Dashboard</Link>
      </header>
      <main>
        <aside aria-label="Settings sections">
          {sections.map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}
        </aside>
        <div className="settings-content">
          <div className="settings-title">
            <h1>Settings</h1>
            <p>Your account on {selfHosted ? "this Envi instance" : "Envi Cloud"}.</p>
          </div>

          <section id="account" className="settings-card">
            <div className="settings-card-head"><h2>Account</h2></div>
            <div className="settings-rows">
              <div className="settings-row">
                <span className="settings-row-icon"><Mail /></span>
                <span className="settings-row-text"><strong>Email address</strong><small>{user.Email}</small></span>
                <span className="settings-row-action">{user.Role === "admin" && <span className="badge selected">Admin</span>}</span>
              </div>
            </div>
          </section>

          <section id="security" className="settings-card">
            <div className="settings-card-head"><h2>Security</h2><p>Each environment&apos;s values are sealed with its own key. Only your password, through your session, or a service token opens them.</p></div>
            {selfHosted
              ? <div className="settings-card-body"><p>At least 10 characters. Forgot it? Your admin can give you a new one.</p><ChangePassword /></div>
              : <SecuritySettings twoFactor={user.TwoFactor} rememberDevices={user.RememberDevices} keyInSession={user.KeyInSession} />}
          </section>

          <section id="api-keys" className="settings-card">
            <div className="settings-card-head"><h2>API keys</h2><p>For scripts and tools that act as you. Service tokens for CI and one-environment access live on each project.</p></div>
            <div className="settings-card-body"><ApiKeys /></div>
          </section>

          <section id="appearance" className="settings-card">
            <div className="settings-card-head"><h2>Appearance</h2></div>
            <div className="settings-rows">
              <div className="settings-row">
                <span className="settings-row-icon"><Palette /></span>
                <span className="settings-row-text"><strong>Theme</strong><small>Light or dark. Saved on this device.</small></span>
                <span className="settings-row-action"><ThemeToggle /></span>
              </div>
            </div>
          </section>

          <section id="device" className="settings-card">
            <div className="settings-card-head"><h2>This device</h2></div>
            <div className="settings-rows">
              <div className="settings-row">
                <span className="settings-row-icon"><LogOut /></span>
                <span className="settings-row-text"><strong>Sign out</strong><small>Ends this browser&apos;s session. Your other devices stay signed in.</small></span>
                <span className="settings-row-action settings-signout"><LogoutButton /></span>
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
