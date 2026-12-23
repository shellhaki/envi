import Link from "next/link";
import { redirect } from "next/navigation";
import { Terminal } from "lucide-react";
import Brand from "@/components/brand";
import { parseSafeNext } from "@/lib/safe-next";
import { account, firstName, instance } from "@/lib/server-api";
import { INSTALL_CLI } from "@/lib/site";
import AuthForm from "./auth-form";
import CopyCommand from "./copy-command";
import EmailFirstForm from "./email-first-form";
import OAuthButtons from "./oauth-buttons";
import PasswordForm from "./password-form";

export default async function AuthPage({ searchParams }: { searchParams: Promise<{ next?: string | string[]; email?: string | string[]; error?: string | string[] }> }) {
  const params = await searchParams;
  const rawNext = params.next;
  const email = (Array.isArray(params.email) ? params.email[0] : params.email) ?? "";
  const next = (Array.isArray(rawNext) ? rawNext[0] : rawNext) ?? "";
  const error = Array.isArray(params.error) ? params.error[0] : params.error;
  const failed = error === "github";
  // Only allow same-site relative paths; lib/safe-next rejects "//host",
  // backslash and encoded-separator tricks by parsing against a dummy origin.
  const safeNext = parseSafeNext(next);
  const [user, server] = await Promise.all([account(), instance()]);
  const password = server.sign_in === "password";
  const start = `/api/auth/envi/start${safeNext ? `?next=${encodeURIComponent(safeNext)}` : ""}`;
  // Envi Auth has the sign-in page. This one only stops to say what went wrong.
  if (server.auth && !user && !error) redirect(start);

  let body;
  if (user) {
    body = <>
      <h1>Welcome back, {firstName(user.Email)}</h1>
      <p>Your Envi session is active.</p>
      <Link className="button accent large" href={safeNext ?? "/dashboard"}>{safeNext ? "Continue" : "Go to dashboard"}</Link>
      <Link className="text-link" href="/">Return home</Link>
    </>;
  } else if (server.auth) {
    body = <>
      <h1>Sign in to Envi</h1>
      <p role="alert" className="form-error">{error === "unavailable" ? "Sign-in isn't available right now. Try again in a minute." : "That sign-in didn't finish. Start again."}</p>
      <a className="button accent large" href={start}>Sign in</a>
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
      {failed && <p role="alert" className="form-error">GitHub sign-in didn&apos;t finish. Try GitHub again, or sign in with your email instead.</p>}
      <EmailFirstForm next={safeNext} initialEmail={email} />
      {github && <div className="auth-divider"><span>or</span></div>}
      <OAuthButtons github={github} next={safeNext} />
      <small>Type your email to begin. New here? You&apos;ll choose a password, then set up two-step sign-in.</small>
    </>;
  } else {
    const github = server.oauth?.includes("github") ?? false;
    body = <>
      <h1>Get started with Envi</h1>
      {failed && <p role="alert" className="form-error">GitHub sign-in didn&apos;t finish. Try GitHub again, or sign in with your email instead.</p>}
      <AuthForm next={safeNext} />
      {github && <div className="auth-divider"><span>or</span></div>}
      <OAuthButtons github={github} next={safeNext} />
      <small>We email you a short-lived code; there is no password to remember.</small>
    </>;
  }

  return <main className="auth-split">
    <section className="auth-card">
      <header><Brand /></header>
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
