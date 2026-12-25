import { Bot, Check, ChevronDown, CreditCard, Eye, FileText, Folder, GitBranch, Home, KeyRound, LockKeyhole, Plus, ScrollText, Search, Settings, SlidersHorizontal, Wallet } from "lucide-react";
import { BrandMark } from "@/components/brand";
import ProductMark from "@/components/product-mark";
import LiveCode, { TypedCode } from "./live-code";
import SiteBadge, { type SiteName } from "./site-badge";

// Pictures of each product, built from markup so they stay sharp and fit any screen. They are decoration:
// the pages hide them from screen readers and say the same in words. Every name and value is made up.

const KEYS = ["DATABASE_URL", "REDIS_URL", "RESEND_API_KEY", "SESSION_SECRET", "STRIPE_SECRET_KEY", "SENTRY_DSN"];

type Task = { agent: string; command: string; secret: string; site: string };

export function ApprovalCard({ agent, command, secret, site }: Task) {
  return <div className="ask">
    <div className="ask-who"><span className="ask-face"><Bot /></span><span><b>{agent}</b><small>wants to run a task</small></span></div>
    <code>{command}</code>
    <dl>
      <div><dt>Secret</dt><dd>{secret}</dd></div>
      <div><dt>Connects to</dt><dd>{site}</dd></div>
    </dl>
    <div className="ask-actions"><span>Allow once</span><span>Always allow</span><span>Deny</span></div>
  </div>;
}

export function SecretsWindow() {
  return <div className="win win-secrets">
    <div className="win-top">
      <svg className="win-logo" viewBox="0 90 375 260"><BrandMark /></svg>
      <span className="win-crumb"><b>northwind</b><i>/</i><Folder />api</span>
      <span className="win-pick"><GitBranch />production<ChevronDown /></span>
      <span className="win-button"><Plus />Add secret</span>
    </div>
    <div className="win-rail">{[Home, Folder, Bot, ScrollText, Settings].map((Icon, i) => <span key={i} className={i === 1 ? "on" : undefined}><Icon /></span>)}</div>
    <div className="win-body">
      <div className="win-tabs">{["Secrets", "Access", "Audit log", "Agents"].map((t, i) => <span key={t} className={i ? undefined : "on"}>{t}</span>)}</div>
      <div className="win-search"><Search />Filter keys</div>
      <div className="win-rows">{KEYS.map((key) => <div key={key}><code>{key}</code><span>••••••••••</span><Eye /></div>)}</div>
    </div>
    <ApprovalCard agent="deployer" command="npm run deploy" secret="STRIPE_SECRET_KEY" site="api.stripe.com" />
  </div>;
}

const CODES: [SiteName, string, string][] = [
  ["Cloudflare", "ops@example.com", "277 701"],
  ["Google", "ada@example.com", "285 620"],
  ["Stripe", "billing@example.com", "293 539"],
  ["npm", "ada", "301 458"],
];

export function CodesApp() {
  return <div className="codes">
    <div className="codes-top"><span><Search />Search</span><Plus /><SlidersHorizontal /></div>
    <div className="codes-now">
      <div className="codes-who"><SiteBadge name="GitHub" /><span><b>GitHub</b><small>ada@example.com</small></span></div>
      <LiveCode />
    </div>
    {CODES.map(([site, who, code]) => <div className="codes-row" key={site}>
      <SiteBadge name={site} /><span><b>{site}</b><small>{who}</small></span><strong>{code}</strong>
    </div>)}
  </div>;
}

/** A sign-in page asking for a code, with Authenticator in front of it. The code types itself in on a loop. */
export function AuthenticatorWindow({ system = "mac" }: { system?: "mac" | "windows" | "linux" }) {
  return <div className="win win-codes">
    <div className={`win-bar ${system}`}><i /><i /><i /><span><LockKeyhole />github.com</span></div>
    <div className="login">
      <SiteBadge name="GitHub" />
      <b>Two-factor authentication</b>
      <p>Enter the code from your authenticator app.</p>
      <TypedCode />
      <div className="login-fill"><ProductMark id="authenticator" /><span>Fill code from Envi</span></div>
      <div className="login-go"><span>Verify</span><span><Check />Signed in</span></div>
    </div>
    <CodesApp />
  </div>;
}

/** The same codes on a phone. */
export function AuthenticatorPhone({ system }: { system: "android" | "iphone" }) {
  return <div className={`phone-frame ${system}`}>
    <div className="phone-status"><b>9:41</b><i /></div>
    <CodesApp />
    <div className="phone-end" />
  </div>;
}

const LOGINS: [SiteName, string][] = [["GitHub", "ada@example.com"], ["Notion", "ada@example.com"], ["Figma", "design@example.com"], ["Spotify", "ada.l"], ["Vercel", "ops@example.com"]];

export function VaultWindow() {
  return <div className="win win-vault">
    <div className="win-top">
      <span className="win-mark"><ProductMark id="vault" /></span>
      <span className="win-crumb"><b>Vault</b></span>
      <span className="win-pick"><LockKeyhole />Locked on this device</span>
      <span className="win-button"><Plus />New item</span>
    </div>
    <div className="vault-kinds">{([[KeyRound, "Logins"], [CreditCard, "Cards"], [FileText, "Notes"], [Wallet, "Phrases"]] as const).map(([Icon, name], i) => <span key={name} className={i ? undefined : "on"}><Icon />{name}</span>)}</div>
    <div className="vault-list">{LOGINS.map(([site, who], i) => <div key={site} className={i ? undefined : "on"}><SiteBadge name={site} /><span><b>{site}</b><small>{who}</small></span></div>)}</div>
    <div className="vault-item">
      <SiteBadge name="GitHub" /><h4>GitHub</h4>
      <dl>
        <div><dt>Username</dt><dd>ada@example.com</dd></div>
        <div><dt>Password</dt><dd>••••••••••••••<Eye /></dd></div>
        <div><dt>Website</dt><dd>github.com</dd></div>
      </dl>
      <span className="win-button">Copy password</span>
    </div>
  </div>;
}
