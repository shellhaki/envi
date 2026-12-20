import Link from "next/link";
import dynamic from "next/dynamic";
import { ArrowRight, ArrowUpRight, Check, ChevronRight, Clock, Cloud, Eye, Folder, History, KeyRound, Layers, LockKeyhole, BookOpen, CreditCard, FileText, Monitor, MonitorCheck, Pencil, Server, Shield, Terminal, Trash2, Users, Workflow } from "@/components/icons";
import { GitHubMark } from "./auth/oauth-buttons";
import Brand from "@/components/brand";
import MobileSidebar from "@/components/mobile-sidebar";
import ThemeToggle from "@/components/theme-toggle";
import HeroHeadline from "@/components/hero-headline";
import CookieConsent from "@/components/cookie-consent";
import CloudOffer from "@/components/landing/cloud-offer";
import DashboardPreview from "@/components/landing/dashboard-preview";
import ScrollStory from "@/components/landing/scroll-story";
import "./home-story.css";
import { redirect } from "next/navigation";
import { upstream, type Instance } from "@/lib/server-api";
import { CLOUD_URL, DOCS_URL as DOCS, GITHUB_URL as GITHUB } from "@/lib/site";

// Below the fold: split the install tabs' client JS out of the landing
// bundle. SSR stays on (the default), so the panel HTML, layout and
// no-JS content are unchanged -- only its chunk loads separately.
const InstallTabs = dynamic(() => import("@/components/landing/install-tabs"));

const PEOPLE: { email: string; perm: "read" | "write" | "manage"; pending?: boolean }[] = [
  { email: "amara@northwind.dev", perm: "manage" },
  { email: "diego@northwind.dev", perm: "write" },
  { email: "priya@northwind.dev", perm: "read" },
  { email: "contractor@studio.io", perm: "read", pending: true },
];
const PERM_ICON = { read: <Eye />, write: <Pencil />, manage: <Shield /> };

const EVENTS: { kind: "read" | "write" | "delete"; label: string; who: string; target: string; when: string }[] = [
  { kind: "write", label: "Updated secrets", who: "diego@northwind.dev", target: "production", when: "2m ago" },
  { kind: "read", label: "Read secrets", who: "Service token · deploy", target: "production", when: "14m ago" },
  { kind: "delete", label: "Deleted a secret", who: "amara@northwind.dev", target: "staging", when: "1h ago" },
  { kind: "read", label: "Read secrets", who: "priya@northwind.dev", target: "development", when: "3h ago" },
];
const EVENT_ICON = { read: Eye, write: Pencil, delete: Trash2 };

// Routes enter the window from both edges. Only the strokes draw on scroll.
function Wiring() {
  return <svg className="tour-wiring" viewBox="0 0 600 400" preserveAspectRatio="none" fill="none">
    {["M0 104 H28 L92 168 H150", "M0 132 H20 L84 196 H150", "M0 160 H12 L76 224 H150",
      "M600 320 H558 L493 255 H440", "M600 292 H566 L501 227 H440", "M600 264 H574 L509 199 H440",
      "M388 0 V22 L344 66 V100", "M404 0 V28 L360 72 V100", "M210 400 V370 L252 328 V290"].map((path) =>
      <path key={path} d={path} stroke="currentColor" strokeOpacity=".64" pathLength="1" strokeDasharray="1" />)}
    <g fill="currentColor">
      <circle cx="28" cy="104" r="3.5" /><circle cx="574" cy="264" r="3.5" />
      <circle cx="388" cy="22" r="3.5" /><circle cx="210" cy="370" r="3.5" />
    </g>
  </svg>;
}

// Bounded stand-in for instance(): the landing page must not hang on a hung
// upstream, so abort after 2s. The hosted fallback on failure is deliberate
// and logged, not silent — a self-hosted instance whose API is unreachable
// briefly gets this marketing page instead of the dashboard.
async function checkSelfHosted() {
  const signal = typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(2000) : undefined;
  try {
    const response = await upstream("/instance", { signal });
    if (!response.ok) {
      console.error(`[landing] instance check returned ${response.status}; serving hosted landing as degraded fallback`);
      return false;
    }
    return ((await response.json()) as Instance).sign_in === "password";
  } catch (error) {
    console.error("[landing] instance check failed; serving hosted landing as degraded fallback", error);
    return false;
  }
}

// The /instance answer is a per-deployment constant, so memoize it across
// requests for ~60s: without this every landing hit live-fetches through the
// no-store upstream (up to the 2s abort) and the page stays uncacheable.
// Concurrent hits share the one in-flight check; the logged hosted fallback
// in checkSelfHosted() still runs whenever a check actually happens.
const SELF_HOSTED_TTL_MS = 60_000;
let selfHostedCheck: { promise: Promise<boolean>; expiresAt: number } | null = null;
function isSelfHosted() {
  const now = Date.now();
  if (!selfHostedCheck || selfHostedCheck.expiresAt <= now) {
    selfHostedCheck = { promise: checkSelfHosted().catch(() => false), expiresAt: now + SELF_HOSTED_TTL_MS };
  }
  return selfHostedCheck.promise;
}

export default async function Home() {
  // A self-hosted instance has no landing page: its home is the dashboard.
  if (await isSelfHosted()) redirect("/dashboard");

  return <div className="site-page">
    <a className="lp-skip-link" href="#main">Skip to content</a>
    <CloudOffer />
    <header className="site-header">
      <div className="site-header-inner">
        <MobileSidebar>
          <nav aria-label="Primary">
            <a href="#install"><Server />Self-host</a>
            <a href="#secrets"><Layers />Product</a>
            <a href="#pricing"><CreditCard />Pricing</a>
            <a href={DOCS}><BookOpen />Docs</a>
            <Link href="/download"><Monitor />Desktop</Link>
            <Link href="/blog"><FileText />Blog</Link>
            <Link href="/changelog"><History />Changelog</Link>
            <a href={CLOUD_URL}><Cloud />Envi Cloud</a>
          </nav>
        </MobileSidebar>
        <Brand />
        <nav aria-label="Primary"><a href="#install">Self-host</a><a href="#secrets">Product</a><a href="#pricing">Pricing</a><a href={DOCS}>Docs</a><Link href="/download">Desktop</Link><Link href="/blog">Blog</Link><Link href="/changelog">Changelog</Link></nav>
        <div className="header-actions">
          <a className="icon-button repo-button" href={GITHUB} aria-label="Envi on GitHub"><GitHubMark /></a>
          <ThemeToggle />
          <a className="button ghost" href={CLOUD_URL}>Envi Cloud</a>
          <a className="button primary" href="#install"><ChevronRight />Install</a>
        </div>

      </div>
    </header>

    <main id="main" tabIndex={-1}>
      <section className="lp-hero home-hero">
        <div className="lp-hero-text">
          <a className="source-link" href={GITHUB}><span aria-hidden="true" />Open source on GitHub<ArrowRight /></a>
          <HeroHeadline />
          <p className="lp-lede">Share encrypted environment variables with your team, track every change, and keep production access separate.</p>
          <div className="lp-hero-actions">
            <a className="button accent large" href="#install"><Terminal />Self-host for free</a>
            <a className="button secondary large" href={CLOUD_URL}><Cloud />Try Envi Cloud</a>
          </div>
        </div>
        <DashboardPreview />
      </section>

      <ScrollStory>
        <section className="tour">
          <div className="tour-intro">
            <h2 data-reveal>From local dev<br />to production<span>.</span></h2>
            <nav className="tour-index" aria-label="Product walkthrough">
              <a href="#secrets"><Layers />Environments</a>
              <a href="#access"><Users />Team access</a>
              <a href="#audit"><History />Audit log</a>
            </nav>
          </div>
          <div className="tour-steps">
            <article className="tour-step" id="secrets" tabIndex={-1}>
              <div className="tour-figure" data-reveal aria-hidden="true">
                <Wiring />
                <div className="tour-window">
                  <div className="tour-bar"><Folder />northwind-api</div>
                  {["development", "staging", "production"].map((env) => <div className="tour-line" key={env}>
                    <span className="env-dot" />{env}<span className="masked">••••••••••</span><LockKeyhole />
                  </div>)}
                  <div className="tour-command"><Terminal />envi run -- npm start</div>
                </div>
              </div>
              <div data-reveal>
                <h3>One project, separate environments</h3>
                <p>Push your .env file once. Switch environments to run the same app with different values, without swapping files by hand.</p>
                <a className="story-link" href={`${DOCS}/concepts/projects-and-environments`}>Explore environments <ArrowRight /></a>
              </div>
            </article>
            <article className="tour-step" id="access" tabIndex={-1}>
              <div className="tour-figure" data-reveal aria-hidden="true">
                <Wiring />
                <div className="tour-window">
                  <div className="tour-bar"><Users />Project members</div>
                  {PEOPLE.map(({ email, perm, pending }) => <div className="tour-line" key={email}>
                    <span className="tour-avatar">{email[0].toUpperCase()}</span>
                    <span className="tour-person">{email}</span>
                    <span className="tour-role">{pending ? <><Clock /> Pending</> : <>{PERM_ICON[perm]} {perm}</>}</span>
                  </div>)}
                </div>
              </div>
              <div data-reveal>
                <h3>Choose who can change production</h3>
                <p>Invite teammates by email and grant read, write or manage access. Joining the team alone doesn’t give a developer production access.</p>
                <a className="story-link" href={`${DOCS}/concepts/access-and-permissions`}>See how permissions work <ArrowRight /></a>
              </div>
            </article>
            <article className="tour-step" id="audit" tabIndex={-1}>
              <div className="tour-figure" data-reveal aria-hidden="true">
                <Wiring />
                <div className="tour-window">
                  <div className="tour-bar"><History />Audit log</div>
                  {EVENTS.map((event) => {
                    const Icon = EVENT_ICON[event.kind];
                    return <div className="tour-event" key={event.when}>
                      <Icon /><div>{event.label}<small>{event.who} · {event.target}</small></div><time>{event.when}</time>
                    </div>;
                  })}
                </div>
              </div>
              <div data-reveal>
                <h3>Trace a change back to its source</h3>
                <p>See which teammate or service token read, updated or deleted a secret. Each entry shows the environment and time.</p>
                <a className="story-link" href={`${DOCS}/web-dashboard`}>Explore the dashboard <ArrowRight /></a>
              </div>
            </article>
          </div>
        </section>

        <section className="protection">
          <div className="lock-print" aria-hidden="true" data-reveal>
            <svg viewBox="-220 -220 440 440" fill="none">
              {Array.from({ length: 33 }, (_, i) => (
                <circle key={i} r={64 + i * 4.5} stroke="currentColor" strokeWidth={i % 6 ? 1.7 : 3}
                  strokeDasharray={i % 6 ? ".1 5" : "1 8"} strokeLinecap="round"
                  strokeDashoffset={i * i / 8} opacity={1 - i / 37} />
              ))}
            </svg>
            <LockKeyhole />
          </div>
          <div data-reveal>
            <h2>How Envi protects<br />your secrets</h2>
            <ul>
              <li><KeyRound /><div><h3>Encryption per environment</h3><p>Each environment has its own key for encrypting secret values.</p></div></li>
              <li><MonitorCheck /><div><h3>Device sign-in</h3><p>Approve the CLI in your browser. Your password stays out of the terminal.</p></div></li>
              <li><Workflow /><div><h3>Scoped service tokens</h3><p>Give a deployment access to the environment it needs, independent of your personal session.</p></div></li>
            </ul>
            <a className="story-link" href={`${DOCS}/concepts/secrets-and-encryption`}>Read about encryption <ArrowRight /></a>
          </div>
        </section>

        <section className="setup" id="install" tabIndex={-1}>
          <div className="story-heading" data-reveal>
            <h2>Install Envi</h2>
            <p>Run the server installer to self-host, or install the CLI to connect to an existing workspace.</p>
          </div>
          <div data-reveal><InstallTabs /></div>
          <div className="setup-links">
            <a className="story-link" href={`${DOCS}/self-hosting`}>Self-hosting guide <ArrowRight /></a>
            <a className="story-link" href={`${DOCS}/installation`}>CLI installation <ArrowRight /></a>
          </div>
        </section>

        <section className="hosting" id="pricing" tabIndex={-1}>
          <h2 data-reveal>Where should Envi run?</h2>
          <div className="hosting-options" data-reveal>
            <div>
              <h3><Server />Self-hosted</h3>
              <strong>Free</strong>
              <p>Run Envi on your infrastructure.</p>
              <ul>
                <li><Check />Unlimited people and projects</li>
                <li><Check />Data stays on your server</li>
                <li><Check />CLI commands for updates and backups</li>
              </ul>
              <a className="button accent large" href="#install"><Terminal />Install on your server</a>
            </div>
            <div>
              <h3><Cloud />Envi Cloud</h3>
              <strong>From $0</strong>
              <p>Let Envi handle hosting and updates.</p>
              <dl className="cloud-rates">
                <div><dt>Individual</dt><dd>$0 · Just you, no extra seats</dd></div>
                <div><dt>PayGo</dt><dd>$0.40 per additional person per month</dd></div>
                <div><dt>Team</dt><dd>First month free, then $4/month for unlimited members</dd></div>
              </dl>
              <a className="button secondary large" href={`${CLOUD_URL}/auth`}>Start on Envi Cloud <ArrowRight /></a>
            </div>
          </div>
        </section>

        <footer className="home-end" data-reveal>
          <Brand />
          <nav aria-label="Product links"><strong>Product</strong><a href={CLOUD_URL}>Envi Cloud</a><Link href="/download">Desktop</Link><a href="#install">Self-host</a></nav>
          <nav aria-label="Resources"><strong>Resources</strong><a href={DOCS}>Docs</a><Link href="/blog">Blog</Link><Link href="/changelog">Changelog</Link><Link href="/support">Support</Link></nav>
          <a className="story-link" href={GITHUB}>GitHub <ArrowUpRight /></a>
        </footer>
      </ScrollStory>
    </main>

    <CookieConsent />
  </div>;
}
