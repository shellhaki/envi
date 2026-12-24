import type { Metadata } from "next";
import { LockKeyhole, Monitor, Smartphone } from "lucide-react";
import { GitHubMark } from "../auth/oauth-buttons";
import CookieConsent from "@/components/cookie-consent";
import LockScene from "@/components/landing/lock-scene";
import { VaultWindow } from "@/components/landing/product-windows";
import Strands from "@/components/landing/strands";
import PingbackWidget from "@/components/pingback-widget";
import ProductMark from "@/components/product-mark";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { DOCS_URL, VAULT_GITHUB_URL, VAULT_URL } from "@/lib/site";
import "../envi.css";
import "../authenticator/authenticator.css";
import "./vault.css";

export const metadata: Metadata = {
  title: "Envi Vault: passwords only you can open",
  description: "A free, open-source place for passwords, cards, notes, contacts and secret phrases, locked on your device.",
  alternates: { canonical: "https://envisecrets.com/vault" },
};

const APPS = ["Chrome", "Safari", "Firefox", "Bitwarden", "1Password", "Proton Pass", "LastPass", "Dashlane", "NordPass", "KeePass"];
const WORDS = Array.from({ length: 12 }, () => "••••••");

export default function VaultPage() {
  return <div className="envi-page">
    <SiteHeader current="vault" />
    <main id="main" tabIndex={-1}>
      <section className="hero">
        <h1>Passwords <mark className="hl">only you</mark> can open</h1>
        <div className="intro">
          <p>Envi Vault keeps your logins, cards, notes, contacts and secret phrases. Your device locks them before they go anywhere.</p>
          <div className="get-buttons">
            <a className="button primary large" href={VAULT_URL}>Open Vault</a>
            <a className="button secondary large" href="#get">Add it to your phone</a>
          </div>
          <p className="soon">Free while in beta. No outside security audit yet</p>
        </div>
        <div className="stage solo" aria-hidden="true"><Strands /><div className="stage-window front"><VaultWindow /></div></div>
      </section>

      <section className="split flip">
        <div className="words">
          <h2>We hold a copy we can’t read</h2>
          <p>Your device locks each item before it leaves. Our servers only pass the locked copy to your other devices.</p>
          <p>Your master password never reaches us. Signing in to your Envi account doesn’t open your Vault either.</p>
        </div>
        <LockScene />
      </section>

      <section className="night">
        <div className="phrase" aria-hidden="true">
          <span><LockKeyhole />Savings wallet</span>
          <ol>{WORDS.map((word, i) => <li key={i}>{word}</li>)}</ol>
          <em>Type your master password to see the words</em>
        </div>
        <div className="pair">
          <h2>Secret phrases get a second lock</h2>
          <p>The words behind a crypto wallet are worth more than a password. Vault asks for your master password each time you look, even when it is already open.</p>
          <p>For large amounts, a hardware wallet and paper are still safer. We say so in the app too.</p>
        </div>
      </section>

      <section className="split">
        <div className="words">
          <h2>Leave your old app in a minute</h2>
          <p>Choose its export file. Vault reads it on your device and shows what it found before it adds anything.</p>
          <p>You can leave again just as easily, with a locked backup or a file other apps read.</p>
        </div>
        <div className="bring vault-apps" aria-hidden="true">{APPS.map((name) => <span key={name}>{name}</span>)}</div>
      </section>

      <section className="get" id="get">
        <h2>Use it everywhere</h2>
        <div className="get-grid">
          <article>
            <Smartphone aria-hidden="true" />
            <h3>Phone</h3>
            <p>On iPhone, open Vault in Safari, tap Share, then Add to Home Screen, and sign in from there. On Android, open Vault in Chrome and press Add in its settings.</p>
            <a className="button secondary large" href={VAULT_URL}>Open on this phone</a>
          </article>
          <article>
            <Monitor aria-hidden="true" />
            <h3>Computer</h3>
            <p>Use it in any current browser, or give it a window of its own. It opens without a connection too.</p>
            <a className="button secondary large" href={VAULT_URL}>Open in this browser</a>
          </article>
        </div>
        <p className="get-note">A browser extension that fills passwords in comes later. For now, tap a password to copy it.</p>
      </section>

      <section className="sight">
        <h2>What a website can’t promise</h2>
        <dl>
          <div><dt>Its code can change</dt><dd>Any web app gets its code from a server each time. If someone took over ours, they could send bad code.</dd></div>
          <div><dt>So we make that hard to hide</dt><dd>The code is public and every release is signed. A job outside our servers compares the live site each hour.</dd></div>
          <div><dt>Nobody can reset it</dt><dd>If you lose your devices, your recovery key and your backup, your items are gone. We can’t open them for you.</dd></div>
        </dl>
      </section>

      <section className="last ember-panel">
        <span className="last-mark"><ProductMark id="vault" plain /></span>
        <h2>Free and open source</h2>
        <p>Read the code, or see <a href={`${DOCS_URL}/vault/security`}>how it keeps things safe</a>.</p>
        <div className="actions"><a className="button primary large" href={VAULT_URL}>Open Vault</a><a className="button secondary large" href={VAULT_GITHUB_URL}><GitHubMark />View the code</a></div>
      </section>
    </main>
    <SiteFooter />
    <CookieConsent />
    <PingbackWidget />
  </div>;
}
