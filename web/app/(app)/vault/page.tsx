import type { Metadata } from "next";
import Link from "next/link";
import { GitHubMark } from "../auth/oauth-buttons";
import CookieConsent from "@/components/cookie-consent";
import LockScene from "@/components/landing/lock-scene";
import { VaultWindow } from "@/components/landing/product-windows";
import Strands from "@/components/landing/strands";
import PingbackWidget from "@/components/pingback-widget";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { ORG_URL } from "@/lib/site";
import "../envi.css";

export const metadata: Metadata = {
  title: "Envi Vault: passwords only you can open",
  description: "A password manager that locks your logins on your device. Coming soon.",
  alternates: { canonical: "https://envisecrets.com/vault" },
};

export default function VaultPage() {
  return <div className="envi-page">
    <SiteHeader current="vault" />
    <main id="main" tabIndex={-1}>
      <section className="hero">
        <h1>Passwords <mark className="hl">only you</mark> can open</h1>
        <div className="intro">
          <p>Envi Vault will keep your logins, cards and notes, and lock them on your device before they sync.</p>
          <a className="button primary large" href={ORG_URL}><GitHubMark />Follow Envi on GitHub</a>
          <p className="soon"><strong>Coming soon</strong> after <Link href="/authenticator">Authenticator</Link></p>
        </div>
        <div className="stage solo" aria-hidden="true"><Strands /><div className="stage-window front"><VaultWindow /></div></div>
      </section>

      <section className="split flip">
        <div className="words">
          <h2>We’ll hold a copy we can’t read</h2>
          <p>Your device will lock each item before it leaves. Our servers will only pass the locked copy to your other devices.</p>
        </div>
        <LockScene />
      </section>

      <section className="sight">
        <h2>What we’re building</h2>
        <dl>
          <div><dt>Fills your logins</dt><dd>A browser extension will fill your username and password on the site they belong to.</dd></div>
          <div><dt>Next to your codes</dt><dd>Vault will sit beside Authenticator, so the password and the code come from one place.</dd></div>
          <div><dt>One Envi account</dt><dd>Sign in with the account you use for Secrets. Signing in alone won’t open your passwords.</dd></div>
        </dl>
      </section>

      <section className="last ember-panel">
        <h2>Secrets is ready now</h2>
        <p>Give your team and your agents the API keys they need, and see every use.</p>
        <div className="actions"><Link className="button primary large" href="/secrets">See Secrets</Link></div>
      </section>
    </main>
    <SiteFooter />
    <CookieConsent />
    <PingbackWidget />
  </div>;
}
