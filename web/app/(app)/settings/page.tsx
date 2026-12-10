import Link from "next/link";
import { redirect } from "next/navigation";
import ApiKeys from "@/components/api-keys";
import Brand from "@/components/brand";
import LogoutButton from "@/components/logout-button";
import ThemeToggle from "@/components/theme-toggle";
import AccountPassword from "@/components/account-password";
import ChangePassword from "@/components/change-password";
import { NewRecoveryKey, RememberDevices } from "@/components/security-options";
import TwoStep from "@/components/two-step";
import { account, instance } from "@/lib/server-api";

export default async function SettingsPage() {
  const [user, server] = await Promise.all([account(), instance()]);
  if (!user) redirect("/auth");
  const password = server.sign_in === "password";
  return (
    <div className="settings-page">
      <header>
        <Brand />
        <div>
          <Link className="button secondary" href="/dashboard">Back to dashboard</Link>
          <ThemeToggle />
        </div>
      </header>
      <main>
        <aside>
          <a href="#account">Account</a>
          <a href="#api-keys">API keys</a>
          <a href="#security">Security</a>
          <a href="#appearance">Appearance</a>
        </aside>
        <div className="settings-content">
          <section id="account">
            <span className="kicker">Account</span>
            <h1>Profile</h1>
            <p>{password
              ? `You sign in to this self-hosted instance with a password${user.Role === "admin" ? ", as its admin" : ""}.`
              : "Your account is created and verified through email OTP."}</p>
            <label>Email address<input value={user.Email} readOnly /></label>
          </section>
          <section id="api-keys">
            <h2>API keys</h2>
            <ApiKeys />
          </section>
          <section id="security">
            <h2>Security</h2>
            {password && <div className="setting-block">
              <span><strong>Password</strong><small>At least 10 characters. Forgot it? Your admin can give you a new one.</small></span>
              <ChangePassword />
            </div>}
            {!password && server.passwords && <>
              <div className="setting-block">
                <span><strong>Password</strong><small>{user.PasswordSet
                  ? "Your password unlocks the keys that protect your secrets. Envi never sees it. At least 10 characters."
                  : "Set a password: it unlocks the keys that protect your secrets, and you sign in with it and a code we email you. At least 10 characters."}</small></span>
                <AccountPassword email={user.Email} isSet={user.PasswordSet && !user.DefaultPassword} />
              </div>
              {user.PasswordSet && <div className="setting-block" id="two-step">
                <span><strong>Two-step sign-in</strong><small>{user.TwoFactor
                  ? "On: after your password and the emailed code, Envi asks for a code from your authenticator app."
                  : "Off. Turn it on so a stolen password and a stolen inbox together still aren't enough."}</small></span>
                <TwoStep enabled={user.TwoFactor} keyInSession={user.KeyInSession} />
              </div>}
              {user.TwoFactor && <div className="setting-row">
                <span><strong>Remember devices for 30 days</strong><small>A browser or terminal that passed every step skips the authenticator code (never the emailed one). Turning this off forgets them all.</small></span>
                <RememberDevices on={user.RememberDevices} />
              </div>}
              {user.PasswordSet && <div className="setting-block">
                <span><strong>Recovery key</strong><small>The only way back to your secrets if you forget your password. Lost it? Make a new one.</small></span>
                <NewRecoveryKey keyInSession={user.KeyInSession} />
              </div>}
            </>}
            <p>Dashboard sessions use rotating refresh tokens in secure, HTTP-only cookies. Secret values are encrypted with a key for each environment, which only your password (through your session) or a service token can open.</p>
            <div className="setting-row">
              <span><strong>Sign out this device</strong><small>Revokes the current refresh token.</small></span>
              <LogoutButton />
            </div>
          </section>
          <section id="appearance">
            <h2>Appearance</h2>
            <p>Choose a plain light or dark interface. Your choice stays on this device.</p>
            <ThemeToggle />
          </section>
        </div>
      </main>
    </div>
  );
}
