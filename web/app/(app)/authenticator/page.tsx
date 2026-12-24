import type { Metadata } from "next";
import { Check, LockKeyhole } from "lucide-react";
import { GitHubMark } from "../auth/oauth-buttons";
import CookieConsent from "@/components/cookie-consent";
import { AuthenticatorWindow } from "@/components/landing/product-windows";
import QrCode from "@/components/landing/qr-code";
import SiteBadge from "@/components/landing/site-badge";
import Strands from "@/components/landing/strands";
import PingbackWidget from "@/components/pingback-widget";
import ProductMark from "@/components/product-mark";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { AUTHENTICATOR_GITHUB_URL as GITHUB } from "@/lib/site";
import "../envi.css";
import "./authenticator.css";

export const metadata: Metadata = {
  title: "Envi Authenticator: sign-in codes that fill themselves in",
  description: "A free, open-source authenticator for Mac, Windows and Linux. Coming soon.",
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
          <a className="button primary large" href={GITHUB}><GitHubMark />Follow it on GitHub</a>
          <p className="soon"><strong>Coming soon</strong> to Mac, Windows and Linux</p>
        </div>
        <div className="stage solo" aria-hidden="true"><Strands /><div className="stage-window front"><AuthenticatorWindow /></div></div>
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
        </div>
      </section>

      <section className="split">
        <div className="words">
          <h2>The same codes on your next computer</h2>
          <p>Sync is off until you sign in. The new computer shows a short code. Type it on the first one and your codes appear.</p>
          <p>We only hold a locked copy, and we can’t open it.</p>
        </div>
        <div className="scene ember-panel two" aria-hidden="true">
          <div className="device"><small>New computer</small><b>Type this on your other computer</b><strong>K7QM-2PVD-9XRT</strong></div>
          <div className="device"><small>First computer</small><b>Add a computer</b><strong className="typed-in">K7QM-2PVD-9XRT</strong><span className="win-button">Add computer</span></div>
        </div>
      </section>

      <section className="sight">
        <h2>Your codes stay yours</h2>
        <dl>
          <div><dt>No account needed</dt><dd>It works on one computer without signing in. Your codes sit in an encrypted file there.</dd></div>
          <div><dt>Locked backups</dt><dd>Keep a locked backup file in any folder. It updates itself when your codes change.</dd></div>
          <div><dt>Locks when you leave</dt><dd>On Mac and Windows, ask for your fingerprint or password after five minutes away.</dd></div>
        </dl>
      </section>

      <section className="last ember-panel">
        <span className="last-mark"><ProductMark id="authenticator" plain /></span>
        <h2>Free and open source</h2>
        <p>Read the code while we finish it, or see <a href={`${GITHUB}/blob/main/docs/architecture.md`}>how it works</a>.</p>
        <div className="actions"><a className="button primary large" href={GITHUB}><GitHubMark />Follow it on GitHub</a></div>
      </section>
    </main>
    <SiteFooter />
    <CookieConsent />
    <PingbackWidget />
  </div>;
}
