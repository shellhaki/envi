import Link from "next/link";
import { Menu } from "@/components/icons";
import Brand from "@/components/brand";
import { MobileMenu } from "@/components/theme-toggle";
import { DOCS_URL as DOCS, GITHUB_URL as GITHUB } from "@/lib/site";

// The header and footer of the public pages (the changelog and the blog).
export function SiteHeader() {
  return <>
    <a className="lp-skip-link" href="#main">Skip to content</a>
    <header className="site-header">
      <div className="site-header-inner">
      <Brand priority />
      <nav aria-label="Primary" className="site-nav-desktop"><Link href="/blog">Blog</Link><a href={DOCS}>Docs</a><a href={GITHUB}>GitHub</a></nav>
      <div className="header-actions">
        <MobileMenu className="site-nav-mobile" label="Menu" panelId="site-nav-mobile-nav" panelLabel="Primary" trigger={<Menu aria-hidden="true" />}>
          <Link href="/blog">Blog</Link><a href={DOCS}>Docs</a><a href={GITHUB}>GitHub</a>
        </MobileMenu>
        <Link className="button primary large" href="/auth">Sign in</Link>
      </div>
    </div>
    </header>
  </>;
}

export function SiteFooter() {
  return <footer className="lp-footer">
    <div><Brand /><span>Secrets workflow for modern teams.</span></div>
    <nav aria-label="Footer"><a href={DOCS}>Docs</a><Link href="/blog">Blog</Link><Link href="/changelog">Changelog</Link><Link href="/support">Support</Link><a href={GITHUB}>GitHub</a><Link href="/auth">Sign in</Link></nav>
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
