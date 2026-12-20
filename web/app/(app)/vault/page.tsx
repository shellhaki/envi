import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Check, Fingerprint, KeyRound, Lock, Share2, ShieldCheck, Smartphone, Timer, WifiOff } from "@/components/icons";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { AutofillDemo, Reveal, VaultPhoneTabs } from "./live";

export const metadata: Metadata = {
  title: "Envi Vault — every password and secret, free",
  description: "Envi Vault is a free personal vault for every password, passkey, code and private file you hold. Zero-knowledge encrypted, autofill on Android, installable on iPhone. Free forever — sponsored by Envi for developers and businesses.",
};

const features = [
  { icon: KeyRound, title: "Logins and passkeys", text: "Passwords, passkeys, and one-tap sign-in for every site and app you use — created strong, saved automatically, filled in one tap." },
  { icon: Timer, title: "2FA codes, built in", text: "Authenticator codes live in the vault beside the login they protect. No second app, no copying codes between windows." },
  { icon: Fingerprint, title: "Unlock with your face", text: "Fingerprint or face unlock on Android. Your vault key stays in the device keystore and never travels unencrypted." },
  { icon: Share2, title: "Share without chat", text: "Send a login or a document as an expiring, one-time link. It opens once, then it is gone — no password in a WhatsApp message ever again." },
  { icon: Lock, title: "Any secret, not just passwords", text: "Recovery codes, licence keys, Wi-Fi passwords, exam portals, delivery codes, seed phrases. If it is a secret, it gets a proper home." },
  { icon: ShieldCheck, title: "Health checks that matter", text: "Reused, weak, and breached passwords flagged in plain language, with a stronger one generated for you on the spot." },
];

const faqs = [
  { q: "Is Envi Vault really free?", a: "Yes — free for individuals, forever, with unlimited passwords and devices. Envi Vault is sponsored by Envi Cloud and Envi Business, the paid products for developers and companies. We would rather you trust Envi with your own passwords first, and reach for Envi at work later." },
  { q: "Can Envi see my passwords?", a: "No. Your vault is encrypted on your device with a key derived from your password and unlock method. The server stores only locked boxes and sealed key copies — the same zero-knowledge design Envi uses for developer secrets. If our servers were stolen tonight, the thief gets ciphertext." },
  { q: "How do I get my passwords out of Chrome or Samsung Pass?", a: "One-tap import. Envi Vault reads exports from Chrome/Google, Apple Passwords, Samsung Pass, Bitwarden, 1Password and plain CSV files, checks them, and keeps the originals untouched until you say so." },
  { q: "What happens if I lose my phone?", a: "Your vault is synced encrypted, so a new phone restores it after sign-in and unlock. Save the recovery key we show you at signup somewhere safe offline — it is the second way in if your password and device are both gone." },
  { q: "Does it work on iPhone?", a: "Yes — install Envi Vault on the iPhone home screen (Share → Add to Home Screen). It opens full-screen like an app and keeps your vault available offline. Android gets the full native app with system autofill; iPhone web keeps you one tap away from copying any login." },
];

export default function VaultLanding() {
  return (
    <div className="site-page vault-page">
      <a className="lp-skip-link" href="#main">Skip to content</a>
      <SiteHeader />
      <main id="main">
        <section className="lp-hero vault-hero">
          <div className="lp-hero-text">
            <span className="lp-pill"><b>Free forever</b> for individuals</span>
            <h1>One vault for your <mark className="hl">passwords</mark></h1>
            <p className="lp-lede">Keep logins, passkeys, two-factor codes and private documents together. Fill in passwords on Android with your fingerprint.</p>
            <div className="lp-hero-actions">
              <a className="button accent" href="/auth">Get Envi Vault free<ArrowRight aria-hidden="true" /></a>
              <a className="button secondary" href="#how">See how it works</a>
            </div>
            <p className="lp-hero-note">Envi’s paid plans cover the cost. No card required.</p>
          </div>
          <div className="vault-phone" aria-label="Preview of the Envi Vault phone app">
            <div className="vault-phone-bar">
              <span className="inline-flex items-center gap-2 text-sm font-semibold"><Lock className="h-4 w-4" aria-hidden="true" />Envi Vault</span>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--muted)]"><Fingerprint className="h-4 w-4" aria-hidden="true" />Unlocked</span>
            </div>
            <VaultPhoneTabs />
            <div className="vault-autofill">
              <p className="text-xs font-medium text-[var(--muted)]">Signing in to GTBank…</p>
              <p className="mt-1.5 flex items-center gap-2 text-sm font-medium"><Fingerprint className="h-4 w-4" aria-hidden="true" />Autofill with Envi Vault</p>
            </div>
          </div>
        </section>

        <section className="lp-integrate" aria-label="Trust basics">
          <div className="vault-how-grid" style={{ maxWidth: 1200, marginInline: "auto", paddingInline: 24 }}>
            <div className="lp-card"><div className="lp-card-body"><ShieldCheck aria-hidden="true" /><strong>Zero-knowledge sync</strong><p>Your vault is encrypted on your device before anything leaves it. We could not read it if we wanted to.</p></div></div>
            <div className="lp-card"><div className="lp-card-body"><WifiOff aria-hidden="true" /><strong>Works offline</strong><p>Unlock and autofill with no signal, no data. Sync catches up when you are back online — data-light by design.</p></div></div>
            <div className="lp-card"><div className="lp-card-body"><Check aria-hidden="true" /><strong>No ads, no trackers</strong><p>Free is sponsored by our paid developer and business products. Your data is never the product.</p></div></div>
          </div>
        </section>

        <div className="overflow-hidden bg-black py-4" aria-hidden="true">
          <div className="vault-marquee flex w-max gap-10 whitespace-nowrap text-base font-medium text-white/70">
            {["Logins", "Passkeys", "2FA codes", "Recovery keys", "Documents", "Wi-Fi passwords", "Logins", "Passkeys", "2FA codes", "Recovery keys", "Documents", "Wi-Fi passwords"].map((w, i) => (<span key={i} className="flex items-center gap-10"><span>{w}</span><span style={{ color: "var(--accent)" }}>·</span></span>))}
          </div>
        </div>

        <section id="features" className="vault-features-band" style={{ position: "relative", overflow: "hidden" }}>
          <div className="lp-section-head">
            <h2>Everything you keep in your head, kept properly.</h2>
            <p>Passwords are only the start. Vault holds every kind of secret a normal person actually has.</p>
          </div>
          <Reveal>
          <div className="lp-dx-grid">
            {features.map((f) => {
              const Icon = f.icon;
              return (
                <div key={f.title} className="lp-card">
                  <div className="lp-card-body">
                    <Icon aria-hidden="true" />
                    <h3>{f.title}</h3>
                    <p>{f.text}</p>
                  </div>
                </div>
              );
            })}
          </div>
          </Reveal>
          <div aria-hidden="true" className="vault-watermark">VAULT</div>
        </section>

        <section id="how" className="lp-section">
          <div className="lp-section-head">
            <h2>From scattered to sealed in three steps.</h2>
            <p>About two minutes, most of it waiting for imports to finish.</p>
          </div>
          <Reveal>
          <div className="vault-how-grid">
            <div className="lp-card"><div className="lp-card-body">
              <p className="lp-card-kicker">1 · Bring them in</p>
              <h3>Import in one tap</h3>
              <p>Move everything from Chrome, Samsung Pass, Apple Passwords, Bitwarden or a CSV export. We check for duplicates and keep your originals until you delete them yourself.</p>
              <div className="vault-chip-row" aria-hidden="true"><span className="vault-chip">Google</span><span className="vault-chip">Samsung Pass</span><span className="vault-chip">Apple Passwords</span><span className="vault-chip">Bitwarden</span><span className="vault-chip">1Password</span><span className="vault-chip">CSV</span></div>
            </div></div>
            <div className="lp-card"><div className="lp-card-body">
              <p className="lp-card-kicker">2 · Lock it your way</p>
              <h3>Password, then fingerprint</h3>
              <p>Your password derives the key that opens your vault — the scrambling happens on your device. After that, fingerprint or face unlocks it in a second.</p>
              <p className="lp-card-foot"><Fingerprint aria-hidden="true" />Biometric unlock on Android</p>
            </div></div>
            <div className="lp-card"><div className="lp-card-body">
              <p className="lp-card-kicker">3 · Autofill everywhere</p>
              <h3>Sign in without typing</h3>
              <p>Open an app or a website and Envi Vault offers the right login. One tap — fingerprint — done. New passwords are saved as you create them.</p>
              <p className="lp-card-foot"><Check aria-hidden="true" />Works offline, syncs when you are back</p>
            </div></div>
          </div>
          </Reveal>
        </section>

        <section className="lp-section" aria-label="Autofill demo">
          <div className="vault-sponsored" style={{ alignItems: "center" }}>
            <div>
              <h2>Watch it fill itself in.</h2>
              <p className="lp-lede" style={{ marginTop: 16 }}>This is the whole daily experience, compressed: open the app, tap Envi Vault, fingerprint, done. No typing passwords from memory, no copying from chat, no reuse.</p>
              <p className="lp-lede" style={{ marginTop: 12 }}>Try the demo — it runs entirely in your browser tab above.</p>
            </div>
            <AutofillDemo />
          </div>
        </section>

        <section className="lp-section" aria-label="Secure sharing">
          <div className="vault-sponsored" style={{ alignItems: "center" }}>
            <div>
              <h2>Share a login without sending the password.</h2>
              <p className="lp-lede" style={{ marginTop: 16 }}>The hostel Wi-Fi, the family Netflix account, the client&apos;s admin panel — send it as an expiring, one-time link instead of a chat message that lives forever. When the moment passes, the link is dead.</p>
              <p className="lp-lede" style={{ marginTop: 12 }}>And when someone no longer needs access, revoke it once, everywhere. No more &quot;who still has that password?&quot;</p>
            </div>
            <div className="vault-share-card">
              <p className="text-sm font-medium">Shared by Ada · expires in 2 hours · 1 view left</p>
              <p className="vault-share-link" style={{ marginTop: 12 }}><Lock className="h-4 w-4 shrink-0" aria-hidden="true" />envi.secrets/vault/s/8f3kq…</p>
              <p className="text-sm text-[var(--muted)]" style={{ marginTop: 12 }}>Recipient verifies their email first. Everything they do is in your audit history.</p>
            </div>
          </div>
        </section>

        <section className="lp-section" aria-label="Why free">
          <div className="lp-section-head">
            <h2>Free forever. Here is who pays.</h2>
            <p>Envi Vault is sponsored by the Envi products companies and developers pay for. You get the personal vault free — and when you build something, Envi is already the name you trust with the serious keys.</p>
          </div>
          <div className="vault-sponsored">
            <div className="lp-card"><div className="lp-card-body">
              <h3>Envi Cloud</h3>
              <p>Developer secrets for apps and infrastructure — projects, environments, CI, CLI and API. Paid plans for teams.</p>
              <p className="lp-card-foot"><Link href="/">See Envi Cloud<ArrowRight aria-hidden="true" /></Link></p>
            </div></div>
            <div className="lp-card"><div className="lp-card-body">
              <h3>Envi Business</h3>
              <p>The same vault discipline for whole organisations: departments, approvals, audit and offboarding. Coming next.</p>
              <p className="lp-card-foot"><Link href="/#pricing">See Envi pricing<ArrowRight aria-hidden="true" /></Link></p>
            </div></div>
          </div>
        </section>

        <section className="lp-section" aria-label="Platforms">
          <div className="lp-section-head">
            <h2>On the phone you already have.</h2>
          </div>
          <div className="vault-platform-grid">
            <div className="lp-card"><div className="lp-card-body">
              <Smartphone aria-hidden="true" />
              <h3>Android app</h3>
              <p>Full native app: system autofill in every app and browser, fingerprint unlock, works offline, syncs in the background.</p>
            </div></div>
            <div className="lp-card"><div className="lp-card-body">
              <Smartphone aria-hidden="true" />
              <h3>iPhone — installable web app</h3>
              <p>No App Store needed. Open Envi Vault in Safari and choose “Add to Home Screen” — it installs like an app and opens full-screen.</p>
            </div></div>
            <div className="lp-card"><div className="lp-card-body">
              <Lock aria-hidden="true" />
              <h3>Every browser</h3>
              <p>The web vault works anywhere for looking things up and managing items, with autofill extensions for Chrome, Firefox, Edge and Safari on the way.</p>
            </div></div>
          </div>
        </section>

        <section className="lp-section" id="faq">
          <div className="lp-section-head"><h2>Questions, answered.</h2></div>
          <div style={{ maxWidth: 820, marginInline: "auto" }}>
            {faqs.map((f) => (
              <details key={f.q} className="lp-faq-item">
                <summary>{f.q}</summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="vault-features-band" style={{ textAlign: "center" }}>
          <div className="lp-section-head" style={{ marginInline: "auto" }}>
            <h2>Your passwords, finally in one place.</h2>
            <p>Free forever for individuals. Set up in about two minutes.</p>
          </div>
          <p><a className="button primary" href="/auth">Get Envi Vault free<ArrowRight aria-hidden="true" /></a></p>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
