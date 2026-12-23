import EmberWaves from "./ember-waves";
import Image from "next/image";
import { Bot, ChevronDown, Clipboard, Download, Eye, Folder, GitBranch, Home, Pencil, Plus, ScrollText, Search, Settings } from "lucide-react";

// A still of the Envi Cloud dashboard, built from markup rather than a screenshot so it stays sharp,
// follows the theme, and changes when the dashboard does. It mirrors the current dashboard shell:
// topbar, expandable icon rail, and a project page with its horizontal tabs. It is decoration:
// inert and hidden from screen readers, since the page says the same in words.

const RAIL = [
  { label: "Overview", icon: Home },
  { label: "Projects", icon: Folder, active: true },
  { label: "Agents", icon: Bot },
  { label: "Audit logs", icon: ScrollText },
  { label: "Settings", icon: Settings },
];

const TABS = ["Secrets", "Access", "Audit log", "Insights", "Settings", "Agents"];

const SECRETS = [
  "DATABASE_URL",
  "REDIS_URL",
  "RESEND_API_KEY",
  "SESSION_SECRET",
  "STRIPE_SECRET_KEY",
  "STRIPE_WEBHOOK_SECRET",
  "SENTRY_DSN",
];

export default function DashboardPreview() {
  return <div className="dp-stage" aria-hidden="true" inert>
    <EmberWaves />
    <svg className="dp-strands" viewBox="0 0 1200 440" preserveAspectRatio="none" fill="none">
      <defs>
        <linearGradient id="ember-strands" x2="0" y2="1">
          <stop stopColor="var(--accent-soft)" />
          <stop offset=".45" stopColor="var(--accent)" />
          <stop offset="1" stopColor="var(--accent-deep)" />
        </linearGradient>
      </defs>
      <g stroke="url(#ember-strands)" strokeWidth="2" strokeLinecap="round" strokeDasharray=".1 5">
        {Array.from({ length: 58 }, (_, i) => (
          <path key={i} d={`M-10 ${25 + i * 6} C170 ${5 + i * 2} 200 ${310 - i * 3} 420 310 S740 420 890 235 S1070 ${15 + i * 6} 1210 ${78 + i * 4}`} />
        ))}
      </g>
    </svg>
    <div className="dp-window">
      <header className="dp-topbar">
        <span className="dp-logo"><Image src="/envi-icon.png" alt="" width={24} height={24} /></span>
        <span className="dp-sep">/</span>
        <span className="dp-org-avatar">N</span>
        <span className="dp-crumb"><strong>northwind</strong><span className="dp-sep">/</span>mock</span>
        <span className="dp-top-actions">
          <span className="dp-top-link">Feedback</span>
          <span className="dp-top-search"><Search />Search…<kbd>⌘ K</kbd></span>
          <span className="dp-top-help">?</span>
          <span className="dp-avatar">A</span>
        </span>
      </header>
      <aside className="dp-rail">
        {RAIL.map(({ label, icon: Icon, active }) => (
          <span key={label} className={active ? "dp-rail-item active" : "dp-rail-item"}>
            <Icon /><span className="dp-rail-label">{label}</span>
          </span>
        ))}
        <span className="dp-rail-account">
          <span className="dp-avatar">A</span>
          <span className="dp-rail-label"><strong>amara</strong><small>amara@northwind.dev</small></span>
        </span>
      </aside>
      <div className="dp-main">
        <div className="dp-scope">
          <span className="dp-scope-project"><Folder /><strong>mock</strong></span>
          <span className="dp-sep">/</span>
          <span className="dp-picker"><GitBranch />default<ChevronDown /></span>
          <span className="dp-actions">
            <span className="button accent"><Plus />Add secret</span>
            <span className="icon-button"><Download /></span>
          </span>
        </div>
        <nav className="dp-ptabs">
          {TABS.map((tab) => <span key={tab} className={tab === "Secrets" ? "active" : undefined}>{tab}</span>)}
        </nav>
        <div className="dp-toolbar">
          <span className="dp-input"><Search />Filter keys</span>
          <span className="dp-input dp-select">All keys<ChevronDown /></span>
        </div>
        <div className="panel">
          <div className="data-table">
            <div className="thead"><span>Key</span><span>Value</span><span /></div>
            {SECRETS.map((key) => <div className="trow" key={key}>
              <code>{key}</code>
              <code className="val">{"•".repeat(14)}</code>
              <div className="cell-actions"><span className="icon-btn"><Eye /></span><span className="icon-btn"><Clipboard /></span><span className="icon-btn"><Pencil /></span></div>
            </div>)}
          </div>
        </div>
      </div>
    </div>
  </div>;
}
