import type { Metadata } from "next";
import { headers } from "next/headers";
import { Check, LockKeyhole } from "lucide-react";
import { GitHubMark } from "../auth/oauth-buttons";
import CookieConsent from "@/components/cookie-consent";
import DevicePicker from "@/components/landing/device-picker";
import { AuthenticatorPhone, AuthenticatorWindow } from "@/components/landing/product-windows";
import QrCode from "@/components/landing/qr-code";
import SiteBadge, { type SiteName } from "@/components/landing/site-badge";
import PingbackWidget from "@/components/pingback-widget";
import ProductMark from "@/components/product-mark";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { deviceFrom } from "@/lib/devices";
import { AUTHENTICATOR_GITHUB_URL as GITHUB, DOCS_URL } from "@/lib/site";
import "../envi.css";
import "./authenticator.css";

export const metadata: Metadata = {
  title: "Envi Authenticator: authentication, made effortless",
  description: "A free, open-source authenticator for Mac, Windows, Linux, Android and iPhone.",
  alternates: { canonical: "https://envisecrets.com/authenticator" },
};

const STICKERS: SiteName[] = ["GitHub", "Google", "Figma", "Notion", "Stripe", "Spotify"];

export default async function AuthenticatorPage() {
  return <div className="envi-page">
    <SiteHeader current="authenticator" />
    <main id="main" tabIndex={-1}>
      <section className="hero">
        <h1>Authentication, made <mark className="hl">effortless</mark>.</h1>
        <p className="concept">Your sign-in codes on your computer and your phone. Free, and open source.</p>
        <div className="stickers" aria-hidden="true">{STICKERS.map((name) => <SiteBadge key={name} name={name} />)}</div>
        <DevicePicker found={deviceFrom((await headers()).get("user-agent") ?? "")} code={<QrCode text="https://envisecrets.com/authenticator" />} previews={{
          mac: <AuthenticatorWindow />,
          windows: <AuthenticatorWindow system="windows" />,
          linux: <AuthenticatorWindow system="linux" />,
          android: <AuthenticatorPhone system="android" />,
          iphone: <AuthenticatorPhone system="iphone" />,
        }} />
      </section>

      <section className="ways">
        <h2>Add a code in seconds</h2>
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
          <h2>New device? Sign in and your codes are there</h2>
          <p>Use the same Envi account on your computer, your phone and the web. Sync is off in the apps until you turn it on.</p>
          <p>Your device locks your codes before they leave it. Your password unlocks them on the next one, and we never get that password.</p>
        </div>
        <div className="scene ember-panel two" aria-hidden="true">
          <div className="device"><small>New phone</small><b>Sign in</b><span className="typed-in">••••••••••••••</span><span className="win-button">Sign in</span></div>
          <div className="device"><small>A moment later</small><b>Your codes</b>
            {([["GitHub", "482 913"], ["Google", "285 620"], ["Stripe", "293 539"]] as const).map(([name, code]) => <span className="device-code" key={name}><SiteBadge name={name} />{name}<strong>{code}</strong></span>)}
          </div>
        </div>
      </section>

      <section className="sight">
        <h2>Your codes stay yours</h2>
        <dl>
          <div><dt>No account needed</dt><dd>The apps work without signing in. Your codes sit in an encrypted file on your device.</dd></div>
          <div><dt>Locked backups</dt><dd>Keep a locked backup file in any folder. It updates itself when your codes change.</dd></div>
          <div><dt>Locks when you leave</dt><dd>Ask for your fingerprint, face or password after you step away. Linux doesn’t have this yet.</dd></div>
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
