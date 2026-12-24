import Link from "next/link";
import { Menu } from "@/components/icons";
import { GitHubMark } from "@/app/(app)/auth/oauth-buttons";
import Brand from "@/components/brand";
import ThemeToggle, { MobileMenu } from "@/components/theme-toggle";
import { PRODUCTS, type ProductId } from "@/lib/products";
import { AUTHENTICATOR_URL, CLOUD_URL, DOCS_URL as DOCS, ORG_URL, SIGN_IN_URL } from "@/lib/site";

// Where "Sign in" goes: a product's page opens that product, once it is released.
const START: Record<ProductId, string> = { vault: SIGN_IN_URL, authenticator: AUTHENTICATOR_URL, secrets: `${CLOUD_URL}/auth` };

// The header and footer of the public pages.
export function SiteHeader({ current }: { current?: ProductId }) {
  const links = <>
    {PRODUCTS.map((p) => <Link key={p.id} href={p.href} aria-current={p.id === current ? "page" : undefined}>{p.name}</Link>)}
    <a href={DOCS}>Docs</a>
    <Link href="/blog">Blog</Link>
  </>;
  return <>
    <a className="lp-skip-link" href="#main">Skip to content</a>
    <header className="site-header">
      <div className="site-header-inner">
        <Brand priority />
        <nav aria-label="Primary" className="site-nav-desktop">{links}</nav>
        <div className="header-actions">
          <a className="icon-button repo-button" href={ORG_URL} aria-label="Envi on GitHub"><GitHubMark /></a>
          <ThemeToggle />
          <MobileMenu className="site-nav-mobile" label="Menu" panelId="site-nav-mobile-nav" panelLabel="Primary" trigger={<Menu aria-hidden="true" />}>{links}</MobileMenu>
          <a className="button primary" href={current ? START[current] : SIGN_IN_URL}>Sign in</a>
        </div>
      </div>
    </header>
  </>;
}

export function SiteFooter() {
  return <footer className="site-end">
    <Brand />
    <nav aria-label="Products"><strong>Products</strong>
      {PRODUCTS.map((p) => <Link key={p.id} href={p.href}>{p.name}</Link>)}
    </nav>
    <nav aria-label="Resources"><strong>Resources</strong>
      <a href={DOCS}>Docs</a><Link href="/blog">Blog</Link><Link href="/changelog">Changelog</Link><Link href="/support">Support</Link>
    </nav>
    <nav aria-label="Company"><strong>Envi</strong>
      <a href={ORG_URL}>GitHub</a><Link href="/privacy">Privacy</Link><Link href="/eula">Terms</Link>
    </nav>
  </footer>;
}

// inline turns `code` spans into <code>.
export function inline(text: string) {
  return text.split(/(`[^`]+`)/).map((part, i) =>
    part.startsWith("`") && part.endsWith("`") ? <code key={i}>{part.slice(1, -1)}</code> : part);
}

export function longDate(date: string) {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}
