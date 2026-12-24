import type { Metadata } from "next";
import { Check, LockKeyhole, Monitor, Smartphone } from "lucide-react";
import CopyCommand from "../auth/copy-command";
import { GitHubMark } from "../auth/oauth-buttons";
import CookieConsent from "@/components/cookie-consent";
import { AuthenticatorWindow } from "@/components/landing/product-windows";
import QrCode from "@/components/landing/qr-code";
import SiteBadge from "@/components/landing/site-badge";
import Strands from "@/components/landing/strands";
import PingbackWidget from "@/components/pingback-widget";
import ProductMark from "@/components/product-mark";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { AUTHENTICATOR_GITHUB_URL as GITHUB, AUTHENTICATOR_URL, DOCS_URL, INSTALL_AUTHENTICATOR } from "@/lib/site";
import "../envi.css";
import "./authenticator.css";

export const metadata: Metadata = {
  title: "Envi Authenticator: sign-in codes that fill themselves in",
  description: "A free, open-source authenticator for your Mac and your phone. Windows and Linux are coming soon.",
  alternates: { canonical: "https://envisecrets.com/authenticator" },
};

export default function AuthenticatorPage() {
  return <div className="envi-page">
    <SiteHeader current="authenticator" />
    <main id="main" tabIndex={-1}>
      <section className="hero">
        <h1>Sign-in codes that <mark className="hl">fill themselves</mark> in</h1>
        <div className="intro">
          <p>A free authenticator for the computer you work on. It sees the box asking for a code and offers to fill it.</p>
          <div className="get-buttons">
            <a className="button primary large" href="#mac">Download for Mac</a>
            <a className="button secondary large" href={AUTHENTICATOR_URL}><Smartphone aria-hidden="true" />Add to home screen</a>
          </div>
          <p className="soon">Windows and Linux are coming soon</p>
        </div>
        <div className="stage solo" aria-hidden="true"><Strands /><div className="stage-window front"><AuthenticatorWindow /></div></div>
      </section>

      <section className="get" id="get">
        <h2>Get Envi Authenticator</h2>
        <div className="get-grid">
          <article id="mac">
            <Monitor aria-hidden="true" />
            <h3>Mac</h3>
            <p>Paste this in Terminal. It puts the app in Applications and opens it.</p>
            <CopyCommand command={INSTALL_AUTHENTICATOR} />
            <details>
              <summary>Download the file instead</summary>
              <p><a href="https://install.envisecrets.com/authenticator">Get the .dmg</a>. Apple hasn’t checked this app yet, so macOS blocks a copy from the browser. To allow it, open System Settings, then Privacy &amp; Security, and press Open Anyway.</p>
            </details>
          </article>
          <article>
            <Smartphone aria-hidden="true" />
            <h3>Phone or any browser</h3>
            <p>Open the web app and add it to your home screen. It works without a connection too. You need an Envi account.</p>
            <a className="button secondary large" href={AUTHENTICATOR_URL}>Open the web app</a>
            <details>
              <summary>How to add it on iPhone</summary>
              <p>Open the web app in Safari, tap Share, then Add to Home Screen. Sign in after you open it from there.</p>
            </details>
          </article>
        </div>
        <p className="get-note">Windows and Linux are coming soon. The web app works there today.</p>
      </section>

      <section className="ways">
        <h2>Add a code without your phone</h2>
        <ul>
          <li>
            <div className="scan ember-panel" aria-hidden="true"><span><QrCode text="https://envisecrets.com" /></span></div>
            <h3>Read it off the screen</h3>
            <p>Leave the QR code open and press one button.</p>
          </li>
          <li>
            <div className="paste" aria-hidden="true"><code>otpauth://totp/GitHub:ada</code><span><SiteBadge name="GitHub" /><b>GitHub</b><Check /></span></div>
            <h3>Paste it</h3>
            <p>A picture, a setup link or the key itself.</p>
          </li>
          <li>
            <div className="bring" aria-hidden="true">{["Google Authenticator", "Ente", "Proton", "2FAS", "Aegis", "Bitwarden"].map((name) => <span key={name}>{name}</span>)}</div>
            <h3>Bring what you have</h3>
            <p>It opens exports from six other apps, and exports yours too.</p>
          </li>
        </ul>
      </section>

      <section className="night">
        <div className="sites" aria-hidden="true">
          <div><span className="address"><LockKeyhole />github.com</span><strong>482 913</strong><em><Check />Code filled</em></div>
          <div><span className="address">github.com.sign-in.example</span><strong>––– –––</strong><em>No code for this site</em></div>
        </div>
        <div className="pair">
          <h2>A copycat page gets nothing</h2>
          <p>A small extension for Chrome, Edge, Brave and Firefox finds the box. It reads the address from your browser, gets one code for that site, and never sees the key behind it.</p>
          <p>The extension isn’t in the browser stores yet. Until then, click a code to copy it, or <a href={`${GITHUB}/tree/main/extension`}>load it yourself</a>.</p>
        </div>
      </section>

      <section className="split">
        <div className="words">
          <h2>The same codes on your next device</h2>
          <p>Sync is off on your Mac until you turn it on. The new device shows a short code. Type it on the first one and your codes appear.</p>
          <p>We only hold a locked copy, and we can’t open it.</p>
        </div>
        <div className="scene ember-panel two" aria-hidden="true">
          <div className="device"><small>New device</small><b>Type this on your other device</b><strong>K7QM-2PVD-9XRT</strong></div>
          <div className="device"><small>First device</small><b>Add a device</b><strong className="typed-in">K7QM-2PVD-9XRT</strong><span className="win-button">Add device</span></div>
        </div>
      </section>

      <section className="sight">
        <h2>Your codes stay yours</h2>
        <dl>
          <div><dt>No account needed</dt><dd>The Mac app works without signing in. Your codes sit in an encrypted file there.</dd></div>
          <div><dt>Locked backups</dt><dd>Keep a locked backup file in any folder. It updates itself when your codes change.</dd></div>
          <div><dt>Locks when you leave</dt><dd>Ask for your fingerprint, face or password after five minutes away.</dd></div>
        </dl>
      </section>

      <section className="last ember-panel">
        <span className="last-mark"><ProductMark id="authenticator" plain /></span>
        <h2>Free and open source</h2>
        <p>Read the code, or see <a href={`${DOCS_URL}/authenticator/security`}>how it keeps codes safe</a>.</p>
        <div className="actions"><a className="button primary large" href="#get">Get the app</a><a className="button secondary large" href={GITHUB}><GitHubMark />View the code</a></div>
      </section>
    </main>
    <SiteFooter />
    <CookieConsent />
    <PingbackWidget />
  </div>;
}
