import Link from "next/link";
import dynamic from "next/dynamic";
import { ArrowRight, ArrowUpRight, Check, ChevronRight, Clock, Cloud, Eye, Folder, History, KeyRound, Layers, LockKeyhole, BookOpen, CreditCard, FileText, Monitor, MonitorCheck, Pencil, Server, Shield, Terminal, Trash2, Users, Workflow } from "@/components/icons";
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
  description: "Secrets your agent can use, never see in chat. Each agent has an identity, asks before it runs, and leaves a receipt. No keys in chat, no .env files passed around.",
};

const APPROVALS: { agent: string; task: string; state: "once" | "always" | "waiting"; pending?: boolean }[] = [
  { agent: "coder", task: "npm run dev", state: "always" },
  { agent: "reviewer", task: "npm test", state: "once" },
  { agent: "deployer", task: "deploy production", state: "waiting", pending: true },
];
const APPROVAL_ICON = { once: <Check />, always: <Shield />, waiting: <Clock /> };
const APPROVAL_LABEL = { once: "Allow once", always: "Always allow", waiting: "Waiting" };

const EVENTS: { kind: "read" | "write" | "delete"; label: string; who: string; target: string; when: string }[] = [
  { kind: "write", label: "Task approved", who: "coder · npm run dev", target: "development", when: "2m ago" },
  { kind: "read", label: "Proxy call allowed", who: "coder · api.stripe.com", target: "production", when: "14m ago" },
  { kind: "delete", label: "Destination blocked", who: "reviewer · unknown host", target: "staging", when: "1h ago" },
  { kind: "read", label: "Credential minted", who: "deployer · GitHub, 1h", target: "production", when: "3h ago" },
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
            <a href="#pricing"><Server />Self-host</a>
            <a href="#secrets"><Layers />Product</a>
            <a href="#pricing"><CreditCard />Pricing</a>
            <a href={DOCS}><BookOpen />Docs</a>
            <Link prefetch={false} href="/download"><Monitor />Desktop</Link>
            <Link prefetch={false} href="/blog"><FileText />Blog</Link>
            <Link prefetch={false} href="/changelog"><History />Changelog</Link>
            <a href={CLOUD_URL}><Cloud />Envi Cloud</a>
          </nav>
        </MobileSidebar>
        <Brand />
        <nav aria-label="Primary"><a href="#pricing">Self-host</a><a href="#secrets">Product</a><a href="#pricing">Pricing</a><a href={DOCS}>Docs</a><Link prefetch={false} href="/download">Desktop</Link><Link prefetch={false} href="/blog">Blog</Link><Link prefetch={false} href="/changelog">Changelog</Link></nav>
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
          <p className="lp-lede">Secrets your agent can use. Never see in chat. Each agent gets its own identity, asks before it runs, and leaves a receipt.</p>
          <div className="lp-hero-actions">
            <a className="button accent large" href={CLOUD_URL}><Cloud />Start with 3 free agents</a>
            <a className="button secondary large" href="/boxd-setup"><Server />Self-host with Boxd</a>
          </div>
        </div>
        <DashboardPreview />
      </section>

      <ScrollStory>
        <section className="tour">
          <div className="tour-intro">
            <h2 data-reveal>Built for agents,<br />controlled by people<span>.</span></h2>
            <nav className="tour-index" aria-label="Product walkthrough">
              <a href="#secrets"><Layers />Agent identity</a>
              <a href="#access"><Users />Approvals</a>
              <a href="#audit"><History />Receipts</a>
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
                <h3>Each agent gets an identity</h3>
                <p>Connect your coder, reviewer and deployer as separate agents, each scoped to the projects and environments it needs. Revoke one without rotating keys for everyone else.</p>
                <a className="story-link" href={`${DOCS}/agents`}>Meet agent identities <ArrowRight /></a>
              </div>
            </article>
            <article className="tour-step" id="access" tabIndex={-1}>
              <div className="tour-figure" data-reveal aria-hidden="true">
                <Wiring />
                <div className="tour-window">
                  <div className="tour-bar"><Shield />Approval requests</div>
                  {APPROVALS.map(({ agent, task, state }) => <div className="tour-line" key={agent}>
                    <span className="tour-avatar">{agent[0].toUpperCase()}</span>
                    <span className="tour-person">{agent} · {task}</span>
                    <span className="tour-role">{APPROVAL_ICON[state]} {APPROVAL_LABEL[state]}</span>
                  </div>)}
                </div>
              </div>
              <div data-reveal>
                <h3>Approve the task, not just the command</h3>
                <p>When an agent needs secrets, you get a card: allow once, always allow, or deny. If the code or destination changes, Envi asks again. Production always asks.</p>
                <a className="story-link" href={`${DOCS}/agents`}>See how approvals work <ArrowRight /></a>
              </div>
            </article>
            <article className="tour-step" id="audit" tabIndex={-1}>
              <div className="tour-figure" data-reveal aria-hidden="true">
                <Wiring />
                <div className="tour-window">
                  <div className="tour-bar"><History />Receipts</div>
                  {EVENTS.map((event) => {
                    const Icon = EVENT_ICON[event.kind];
                    return <div className="tour-event" key={event.when}>
                      <Icon /><div>{event.label}<small>{event.who} · {event.target}</small></div><time>{event.when}</time>
                    </div>;
                  })}
                </div>
              </div>
              <div data-reveal>
                <h3>A receipt for every use</h3>
                <p>Approvals, proxy calls, blocked destinations and minted credentials are recorded with the agent, scope and time. Secret values never appear in a receipt.</p>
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
            <h2>How Envi keeps<br />agents in bounds</h2>
            <ul>
              <li><KeyRound /><div><h3>Secret proxy</h3><p>The agent calls an API through Envi. Envi attaches the key server-side and returns only the response, so the value never reaches the agent.</p></div></li>
              <li><MonitorCheck /><div><h3>Minted credentials</h3><p>For GitHub and AWS, Envi mints a short-lived credential scoped to the job. It expires within the hour instead of living in a config file.</p></div></li>
              <li><Workflow /><div><h3>Egress allowlist</h3><p>An approved task declares the destinations it may reach. A new destination asks again, and blocked attempts leave a receipt.</p></div></li>
            </ul>
            <a className="story-link" href={`${DOCS}/agents`}>Read the agent guide <ArrowRight /></a>
          </div>
        </section>

        <section className="setup" id="install" tabIndex={-1}>
          <div className="story-heading" data-reveal>
            <h2>Connect your first agent</h2>
            <p>Install the CLI, connect an agent over MCP, and approve its first task. Self-host Envi, or start on Envi Cloud.</p>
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
              <p>Run on your own server or deploy on Boxd. Boxd bills separately for the machine.</p>
              <ul>
                <li><Check />Unlimited people, projects and agents</li>
                <li><Check />Data stays on your server</li>
                <li><Check />CLI commands for updates and backups</li>
              </ul>
              <a className="button accent large" href="/boxd-setup"><Server />Self-host with Boxd</a>
              <a className="story-link" href={`${DOCS}/self-hosting#what-you-need`}>Manual setup <ArrowRight /></a>
            </div>
            <div>
              <h3><Cloud />Envi Cloud</h3>
              <strong>From $0</strong>
              <p>Let Envi handle hosting and updates.</p>
              <dl className="cloud-rates">
                <div><dt>Individual</dt><dd>$0 · 3 agents, just you</dd></div>
                <div><dt>PayGo</dt><dd>$0.40 per additional person per month, unlimited agents</dd></div>
                <div><dt>Team</dt><dd>First month free, then $4/month for unlimited members and agents</dd></div>
              </dl>
              <a className="button secondary large" href={`${CLOUD_URL}/auth`}>Start on Envi Cloud <ArrowRight /></a>
            </div>
          </div>
        </section>

        <footer className="home-end" data-reveal>
          <Brand />
          <nav aria-label="Product links"><strong>Product</strong><a href={CLOUD_URL}>Envi Cloud</a><Link prefetch={false} href="/download">Desktop</Link><a href="#pricing">Self-host</a></nav>
          <nav aria-label="Resources"><strong>Resources</strong><a href={DOCS}>Docs</a><Link prefetch={false} href="/blog">Blog</Link><Link prefetch={false} href="/changelog">Changelog</Link><Link prefetch={false} href="/support">Support</Link></nav>
          <a className="story-link" href={GITHUB}>GitHub <ArrowUpRight /></a>
        </footer>
      </ScrollStory>
    </main>

    <CookieConsent />
    <PingbackWidget />
  </div>;
}
