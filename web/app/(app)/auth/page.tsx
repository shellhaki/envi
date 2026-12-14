import Link from "next/link";
import { Terminal } from "lucide-react";
import Brand from "@/components/brand";
import ThemeToggle from "@/components/theme-toggle";
import { account, firstName, instance } from "@/lib/server-api";
import { INSTALL_CLI } from "@/lib/site";
import AccountPasswordForm from "./account-password-form";
import AuthForm from "./auth-form";
import CopyCommand from "./copy-command";
import OAuthButtons from "./oauth-buttons";
import PasswordForm from "./password-form";

export default async function AuthPage({ searchParams }: { searchParams: Promise<{ next?: string | string[]; email?: string | string[]; error?: string | string[] }> }) {
  const params = await searchParams;
  const rawNext = params.next;
  const email = (Array.isArray(params.email) ? params.email[0] : params.email) ?? "";
  const next = (Array.isArray(rawNext) ? rawNext[0] : rawNext) ?? "";
  const failed = (Array.isArray(params.error) ? params.error[0] : params.error) === "github";
  // Only allow same-site relative paths; reject "//host" protocol-relative URLs.
  const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : undefined;
  const [user, server] = await Promise.all([account(), instance()]);
  const password = server.sign_in === "password";

  let body;
  if (user) {
    body = <>
      <h1>Welcome back, {firstName(user.Email)}</h1>
      <p>Your Envi session is active.</p>
      <Link className="button accent large" href={safeNext ?? "/dashboard"}>{safeNext ? "Continue" : "Go to dashboard"}</Link>
      <Link className="text-link" href="/">Return home</Link>
    </>;
  } else if (password) {
    body = <>
      <h1>Sign in to Envi</h1>
      <p>Use the email and password your admin gave you.</p>
      <PasswordForm next={safeNext} />
      <small>Forgot your password? Ask your admin for a new one.</small>
    </>;
  } else if (server.passwords) {
    const github = server.oauth?.includes("github") ?? false;
    body = <>
      <h1>Sign in to Envi</h1>
      <AccountPasswordForm next={safeNext} initialEmail={email} />
      <div className="auth-divider"><span>or</span></div>
      <OAuthButtons github={github} next={safeNext} />
      {failed && <p className="form-error">GitHub sign-in failed. Try again.</p>}
      <small>Your password never leaves this device. After it, we email you a code to make sure it&apos;s you.</small>
    </>;
  } else {
    const github = server.oauth?.includes("github") ?? false;
    body = <>
      <h1>Get started with Envi</h1>
      <AuthForm next={safeNext} />
      <div className="auth-divider"><span>or</span></div>
      <OAuthButtons github={github} next={safeNext} />
      {failed && <p className="form-error">GitHub sign-in failed. Try again.</p>}
      <small>We email you a short-lived code; there is no password to remember.</small>
    </>;
  }

  return <main className="auth-split">
    <section className="auth-card">
      <header><Brand /><ThemeToggle /></header>
      <div className="auth-body">{body}</div>
    </section>
    <aside className="auth-aside">
      <div className="auth-aside-inner">
        <h2>Your team&apos;s secrets<span>without the .env file</span>on every machine</h2>
        <div className="cli-box">
          <div className="cli-box-head"><Terminal /> Install the CLI</div>
          <CopyCommand command={INSTALL_CLI} />
        </div>
        <div className="auth-works">
          <span className="label">Works with</span>
          <ul><li>Your own server</li><li>Docker</li><li>GitHub Actions</li><li>Cloudflare Workers</li></ul>
        </div>
      </div>
    </aside>
  </main>;
}
