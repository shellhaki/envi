import Link from "next/link";
import { redirect } from "next/navigation";
import Brand from "@/components/brand";
import LogoutButton from "@/components/logout-button";
import { account, firstName, instance } from "@/lib/server-api";
import { INSTALL_CLI } from "@/lib/site";
import CopyCommand from "../auth/copy-command";
import PaymentCard from "./payment-card";
import SkipButton from "./skip-button";

// First run after sign-up: install the CLI, sign it in, optionally add a
// payment method for the free month. Skipping finishes onboarding too.
export default async function WelcomePage() {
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
          <p>You create and run secrets from your terminal. Run this in yours: it installs the CLI and signs it in to finish setting up your account.</p>
        </div>
      </div>
      <div className="welcome-stack">
        <section className="panel">
          <div className="panel-head"><h2>Run in your terminal</h2></div>
          <div className="welcome-commands">
            <CopyCommand command={INSTALL_CLI} />
            <CopyCommand command="envi auth" />
          </div>
          <p className="welcome-hint"><code>envi auth</code> opens the browser so you can approve this machine.</p>
        </section>
        {server.billing && <PaymentCard />}
      </div>
      <div className="welcome-foot">
        <SkipButton />
        <Link className="text-link" href="/docs/cli">CLI reference</Link>
      </div>
    </main>
  );
}
