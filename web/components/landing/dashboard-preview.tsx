import EmberWaves from "./ember-waves";
import Image from "next/image";
import { ChevronDown, Clipboard, CreditCard, Download, Eye, Folder, KeyRound, LayoutDashboard, Pencil, Plus, ScrollText, Search, Users } from "@/components/icons";

// A still of the Envi Cloud dashboard, built from markup rather than a screenshot so it stays sharp,
// follows the theme, and changes when the dashboard does. It is decoration: inert and hidden from
// screen readers, since the page says the same in words.

const NAV = [
  [{ label: "Overview", icon: LayoutDashboard }, { label: "Secrets", icon: KeyRound, active: true }, { label: "Projects", icon: Folder }],
  [{ label: "Access", icon: Users }, { label: "Audit log", icon: ScrollText }],
  [{ label: "Billing", icon: CreditCard }],
];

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
      <aside className="dp-side">
        <div className="dp-brand"><Image src="/envi-icon.png" alt="" width={26} height={26}  /><strong>northwind</strong><ChevronDown /></div>
        {NAV.map((group, i) => <div className="dp-group" key={i}>
          {group.map(({ label, icon: Icon, active }) => <span key={label} className={active ? "active" : undefined}><Icon />{label}</span>)}
        </div>)}
        <div className="dp-user"><span className="avatar">AM</span><span><strong>amara</strong><small>amara@northwind.dev</small></span></div>
      </aside>
      <div className="dp-main">
        <div className="dp-title">
          <div><h2>Secrets</h2><p>northwind-api</p></div>
          <div className="dp-actions"><span className="button accent"><Plus />Add secret</span><span className="icon-button"><Download /></span></div>
        </div>
        <div className="dp-tabs"><span>development</span><span>staging</span><span className="active prod">production</span></div>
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
