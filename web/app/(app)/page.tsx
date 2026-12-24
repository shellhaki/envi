import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { Check } from "@/components/icons";
import CookieConsent from "@/components/cookie-consent";
import LiveCode from "@/components/landing/live-code";
import LockScene from "@/components/landing/lock-scene";
import OldLinks from "@/components/landing/old-links";
import ProductStage from "@/components/landing/product-stage";
import { ApprovalCard, AuthenticatorWindow, SecretsWindow, VaultWindow } from "@/components/landing/product-windows";
import SiteBadge from "@/components/landing/site-badge";
import Strands from "@/components/landing/strands";
import PingbackWidget from "@/components/pingback-widget";
import ProductMark from "@/components/product-mark";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { PRODUCTS, type ProductId } from "@/lib/products";
import { isSelfHosted } from "@/lib/self-hosted";
import { SIGN_UP_URL } from "@/lib/site";
import "./envi.css";

// Whether this is a self-hosted instance is only known when the page is asked for.
export const revalidate = 0;

export const metadata: Metadata = {
  title: "Envi: one safe place for your passwords, codes and keys",
  description: "Envi Vault for passwords, Envi Authenticator for sign-in codes and Envi Secrets for API keys. Take one or all three.",
  alternates: { canonical: "https://envisecrets.com" },
};

const CHAPTERS: Record<ProductId, { title: string; text: string; sight: ReactNode; scene: ReactNode }> = {
  vault: {
    title: "Passwords only you can open",
    text: "Envi Vault keeps your logins, cards, notes, contacts and secret phrases. Your device locks them before they sync.",
    sight: "Your device locks everything before it syncs, and we can’t open it. Your master password never leaves your device.",
    scene: <LockScene />,
  },
  authenticator: {
    title: "Sign-in codes on the computer you’re using",
    text: "Envi Authenticator puts the code in the page for you, so your phone stays in your pocket. On your Mac, or in any browser.",
    sight: "Your device locks your codes before they sync, and we can’t open them. On a Mac you can leave sync off.",
    scene: <div className="scene code-panel" aria-hidden="true"><span className="code-site"><SiteBadge name="GitHub" /><b>GitHub</b>ada@example.com</span><LiveCode /></div>,
  },
  secrets: {
    title: "Your agent asks before it uses a key",
    text: "Envi Secrets holds the API keys your team and your coding agents need. You allow a task once, always allow it, or deny it.",
    sight: <>Values are encrypted in our database. Our server opens one only while it answers a person, token or agent with access. To keep them off our servers, <Link href="/secrets#pricing">run Envi on your own</Link>.</>,
    scene: <div className="scene ember-panel" aria-hidden="true">
      <div className="shell">
        <p><i>$</i> envi run -- npm run emails</p>
        <p className="shell-wait">Waiting for approval</p>
        <p className="shell-done"><Check />Approved. 1 secret added to this run.</p>
      </div>
      <ApprovalCard agent="coder" command="npm run emails" secret="RESEND_API_KEY" site="api.resend.com" />
    </div>,
  },
};

export default async function Home() {
  // A self-hosted instance has no public pages: its home is the dashboard.
  if (await isSelfHosted()) redirect("/dashboard");

  return <div className="envi-page">
    <OldLinks />
    <SiteHeader />
    <main id="main" tabIndex={-1}>
      <section className="hero">
        <h1><mark className="hl">One safe place</mark> for your passwords, codes and keys</h1>
        <p className="concept">Envi looks after everything you, your team and your AI agents use to sign in. Take one product or all three.</p>
        <ProductStage windows={{ secrets: <SecretsWindow />, authenticator: <AuthenticatorWindow />, vault: <VaultWindow /> }}>
          <Strands />
        </ProductStage>
      </section>

      {/* Every product gets the same space: one heading, one paragraph, one button and one scene. */}
      {PRODUCTS.map((p, i) => {
        const { title, text, scene } = CHAPTERS[p.id];
        return <section key={p.id} className={i % 2 ? "split flip" : "split"}>
          <div className="words">
            <p className="which"><ProductMark id={p.id} /><strong>{p.name}</strong>{p.live ? "Available now" : "Coming soon"}</p>
            <h2>{title}</h2>
            <p>{text}</p>
            <Link className="button secondary large" href={p.href}>See {p.name}</Link>
          </div>
          {scene}
        </section>;
      })}

      <section className="sight">
        <h2>What Envi can see</h2>
        <dl>
          {PRODUCTS.map((p) => <div key={p.id}><dt><ProductMark id={p.id} />{p.name}</dt><dd>{CHAPTERS[p.id].sight}</dd></div>)}
        </dl>
      </section>

      <section className="last ember-panel">
        <h2>One Envi account for all three</h2>
        <p>Sign in once, then open Vault, Authenticator and Secrets. Signing in alone never opens your Vault.</p>
        <div className="actions"><a className="button primary large" href={SIGN_UP_URL}>Create your account</a></div>
      </section>
    </main>
    <SiteFooter />
    <CookieConsent />
    <PingbackWidget />
  </div>;
}
