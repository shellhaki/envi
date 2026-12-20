import Link from "next/link";
import { redirect } from "next/navigation";
import Brand from "@/components/brand";
import LogoutButton from "@/components/logout-button";
import { account, firstName, instance } from "@/lib/server-api";
import { INSTALL_CLI } from "@/lib/site";
import CopyCommand from "../auth/copy-command";
import SkipButton from "./skip-button";
import StartTeamButton from "./start-team-button";

// First run after sign-up: install the CLI and sign it in. Skipping
// finishes onboarding too.
export default async function WelcomePage() {
  const local = process.env.NODE_ENV === "development" && process.env.ENVI_LOCAL_DEV === "1";
  const [user, server] = await Promise.all([account(), instance()]);
  if (!user) redirect("/auth");
  if (user.Onboarded) redirect("/dashboard");

  return (
    <main className="product-page welcome">
      <div className="welcome-top">
        <Brand />
        <LogoutButton />
      </div>
      <div className="page-title">
        <div>
          <span className="eyebrow welcome-eyebrow">Welcome, {firstName(user.Email)}</span>
          <h1>Set up the Envi CLI</h1>
          {local ? <p>Sign in with the local CLI built by <code>make dev</code>.</p> : <p>Run the two commands below in your terminal to install the Envi CLI and sign in this machine — <code>envi auth</code> opens your browser to approve it.</p>}
        </div>
      </div>
      <div className="welcome-stack">
        <section className="panel">
          <div className="panel-head"><h2>Run in your terminal</h2></div>
          <div className="welcome-commands">
            {!local && <CopyCommand command={INSTALL_CLI} />}
            <CopyCommand command={local ? "envii auth" : "envi auth"} />
          </div>
        </section>
        {!local && <section className="panel">
          <div className="panel-head"><h2>Team</h2></div>
          <p className="welcome-hint">Team is billed monthly by invoice — pay by card or transfer at checkout. Add your card now and your first month is free.</p>
          <StartTeamButton />
          <Link className="text-link" href="/dashboard/billing">See billing</Link>
        </section>}
      </div>
      <div className="welcome-foot">
        <SkipButton billing={server.billing} />
        <Link className="text-link" href="/docs/cli">CLI reference</Link>
      </div>
    </main>
  );
}
