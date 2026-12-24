import Link from "next/link";
import dynamic from "next/dynamic";
import { ArrowRight, ArrowUpRight, BookOpen, Cloud, CreditCard, FileText, Folder, History, Layers, LockKeyhole, Monitor, Shield, Terminal } from "@/components/icons";
import { GitHubMark } from "./auth/oauth-buttons";
import Brand from "@/components/brand";
import MobileSidebar from "@/components/mobile-sidebar";
import ThemeToggle from "@/components/theme-toggle";
import HeroHeadline from "@/components/hero-headline";
import CookieConsent from "@/components/cookie-consent";
import PingbackWidget from "@/components/pingback-widget";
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

// Instance routing is determined at request time, including on self-hosted installs.
export const revalidate = 0;

export const metadata = {
  title: "Envi: secrets manager for your agents and your team",
  description: "Give each agent its own identity and access. It asks before it uses a secret, every use is recorded, and keys stay out of chat.",
};

const APPROVALS = [
  { agent: "coder", task: "npm run dev", state: "Always allowed" },
  { agent: "reviewer", task: "npm test", state: "Allowed once" },
  { agent: "deployer", task: "npm run deploy", state: "Waiting" },
];

const EVENTS = [
  { label: "Task approved", detail: "coder in development", when: "2m ago" },
  { label: "Secrets requested", detail: "coder in development", when: "14m ago" },
  { label: "Command denied", detail: "reviewer in staging", when: "1h ago" },
  { label: "Task approved", detail: "deployer in production", when: "3h ago" },
];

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
            <a href="#secrets"><Layers />Product</a>
            <a href="#pricing"><CreditCard />Pricing</a>
            <a href={DOCS}><BookOpen />Docs</a>
            <Link prefetch={false} href="/download"><Monitor />Download</Link>
            <Link prefetch={false} href="/blog"><FileText />Blog</Link>
            <Link prefetch={false} href="/changelog"><History />Changelog</Link>
            <a href={CLOUD_URL}><Cloud />Envi Cloud</a>
          </nav>
        </MobileSidebar>
        <Brand />
        <nav aria-label="Primary"><a href="#secrets">Product</a><a href="#pricing">Pricing</a><a href={DOCS}>Docs</a><Link prefetch={false} href="/download">Download</Link><Link prefetch={false} href="/blog">Blog</Link><Link prefetch={false} href="/changelog">Changelog</Link></nav>
        <div className="header-actions">
          <a className="icon-button repo-button" href={GITHUB} aria-label="Envi on GitHub"><GitHubMark /></a>
          <ThemeToggle />
          <a className="button ghost" href={CLOUD_URL}>Envi Cloud</a>
          <a className="button primary" href="#install">Install</a>
        </div>

      </div>
    </header>

    <main id="main" tabIndex={-1}>
      <section className="lp-hero home-hero">
        <div className="lp-hero-text">
          <HeroHeadline />
          <p className="lp-lede">Each agent gets its own identity and asks before it uses a secret. Envi records every use and keeps keys out of chat.</p>
          <div className="lp-hero-actions">
            <a className="button accent large" href={CLOUD_URL}>Start with 3 free agents</a>
            <a className="button secondary large" href="#pricing">Self-host</a>
          </div>
        </div>
        <DashboardPreview />
      </section>

      <ScrollStory>
        <section className="tour">
          <h2 data-reveal>Control what each agent can use</h2>
          <article className="tour-step" id="secrets" tabIndex={-1}>
            <div data-reveal>
              <h3>Give each agent its own access</h3>
              <p>Connect your coder, reviewer and deployer as separate agents. Choose the projects and environments each one needs. Revoke one without rotating keys for the rest.</p>
            </div>
            <div className="tour-window" data-reveal aria-hidden="true">
              <div className="tour-bar"><Folder />northwind-api</div>
              {["development", "staging", "production"].map((env) => <div className="tour-line" key={env}>
                {env}<span className="masked">••••••••••</span><LockKeyhole />
              </div>)}
              <div className="tour-command"><Terminal />envi run -- npm start</div>
            </div>
          </article>
          <article className="tour-step" id="access" tabIndex={-1}>
            <div data-reveal>
              <h3>Approve each task</h3>
              <p>When an agent needs secrets, allow the task once, always allow it, or deny it. Envi asks again if the code or destination changes. Production always asks.</p>
            </div>
            <div className="tour-window" data-reveal aria-hidden="true">
              <div className="tour-bar"><Shield />Approval requests</div>
              {APPROVALS.map(({ agent, task, state }) => <div className="tour-line" key={agent}>
                <span className="tour-task">{agent}<code>{task}</code></span>
                <span className="tour-state">{state}</span>
              </div>)}
            </div>
          </article>
          <article className="tour-step" id="audit" tabIndex={-1}>
            <div data-reveal>
              <h3>See every use</h3>
              <p>Envi records requests, approvals and denials with the agent and time. Secret values never appear in the log.</p>
            </div>
            <div className="tour-window" data-reveal aria-hidden="true">
              <div className="tour-bar"><History />Audit log</div>
              {EVENTS.map((event) => <div className="tour-event" key={event.when}>
                <div>{event.label}<small>{event.detail}</small></div><time>{event.when}</time>
              </div>)}
            </div>
          </article>
        </section>

        <section className="protection">
          <h2 data-reveal>Limit how keys are used</h2>
          <ul data-reveal>
            <li><h3>Approve the command</h3><p>The agent sends the exact command and what it does in plain English. Approve once, or always allow this command.</p></li>
            <li><h3>Notifications, not hunting</h3><p>Requests land in the bell beside your profile, with email and push on by default.</p></li>
            <li><h3>Changed code asks again</h3><p>Approval binds to the code that runs. Edit it, and the next run needs a fresh answer. Production asks every time.</p></li>
          </ul>
          <a className="story-link" href={`${DOCS}/agents`}>Read the agent guide <ArrowRight /></a>
        </section>

        <section className="setup" id="install" tabIndex={-1}>
          <div className="story-heading" data-reveal>
            <h2>Connect your first agent</h2>
            <p>Install the CLI, connect an agent over MCP, and approve its first task.</p>
          </div>
          <div data-reveal><InstallTabs /></div>
          <div className="setup-links">
            <a className="story-link" href={`${DOCS}/self-hosting`}>Self-hosting guide</a>
            <a className="story-link" href={`${DOCS}/installation`}>CLI installation</a>
          </div>
        </section>

        <section className="hosting" id="pricing" tabIndex={-1}>
          <h2 data-reveal>Where should Envi run?</h2>
          <div className="hosting-options" data-reveal>
            <div>
              <h3>Self-hosted</h3>
              <strong>Free</strong>
              <p>Run on your own server or deploy on Boxd. Boxd bills separately for the machine.</p>
              <ul>
                <li>Unlimited people, projects and agents</li>
                <li>Data stays on your server</li>
                <li>CLI commands for updates and backups</li>
              </ul>
              <a className="button secondary large" href="/boxd-setup">Self-host with Boxd</a>
              <a className="story-link" href={`${DOCS}/self-hosting#what-you-need`}>Set up your own server</a>
            </div>
            <div>
              <h3>Envi Cloud</h3>
              <strong>From $0</strong>
              <p>Let Envi handle hosting and updates.</p>
              <dl className="cloud-rates">
                <div><dt>Individual</dt><dd>$0 for one person and 3 agents</dd></div>
                <div><dt>PayGo</dt><dd>$0.40 per additional person per month, unlimited agents</dd></div>
                <div><dt>Team</dt><dd>First month free, then $4/month for unlimited members and agents</dd></div>
              </dl>
              <a className="button secondary large" href={`${CLOUD_URL}/auth`}>Start on Envi Cloud</a>
            </div>
          </div>
        </section>

        <footer className="home-end" data-reveal>
          <Brand />
          <nav aria-label="Product links"><strong>Product</strong><a href={CLOUD_URL}>Envi Cloud</a><Link prefetch={false} href="/download">Download</Link><a href="#pricing">Self-host</a></nav>
          <nav aria-label="Resources"><strong>Resources</strong><a href={DOCS}>Docs</a><Link prefetch={false} href="/blog">Blog</Link><Link prefetch={false} href="/changelog">Changelog</Link><Link prefetch={false} href="/support">Support</Link></nav>
          <a className="story-link" href={GITHUB}>GitHub <ArrowUpRight /></a>
        </footer>
      </ScrollStory>
    </main>

    <CookieConsent />
    <PingbackWidget />
  </div>;
}
