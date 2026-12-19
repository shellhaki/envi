import type { Metadata } from "next";
import Link from "next/link";
import { Menu } from "lucide-react";
import Brand from "@/components/brand";
import ThemeToggle, { MobileMenu } from "@/components/theme-toggle";
import Platforms from "./platforms";
import { DOCS_URL as DOCS, GITHUB_URL as GITHUB } from "@/lib/site";

export const metadata: Metadata = {
  title: "Download Envi",
  description: "A menu bar panel and a window for your secrets. Find a secret and copy it from any app with Option-Command-E.",
};

export default function Download() {
  return <div className="site-page">
    <a className="lp-skip-link" href="#main">Skip to content</a>
    <header className="site-header">
      <div className="site-header-inner">
        <Brand />
        <nav aria-label="Primary" className="site-nav-desktop"><Link href="/">Home</Link><a href={DOCS}>Docs</a><Link href="/changelog">Changelog</Link></nav>
        <div className="header-actions">
          <MobileMenu className="site-nav-mobile" label="Menu" panelId="download-mobile-nav" panelLabel="Primary" trigger={<Menu aria-hidden="true" />}>
            <Link href="/">Home</Link><a href={DOCS}>Docs</a><Link href="/changelog">Changelog</Link>
          </MobileMenu>
          <ThemeToggle /><Link className="button primary" href="/auth">Sign in</Link>
        </div>
      </div>
    </header>

    <main id="main" tabIndex={-1} className="changelog download">
      <div className="changelog-head">
        <span className="kicker">Download</span>
        <h1>Get Envi</h1>
        <p>
          The Mac app puts your secrets a keystroke away: press <kbd>⌥⌘E</kbd> in any app, type a name and press
          Return to copy it. The CLI runs your apps with their secrets on any system.
        </p>
      </div>

      <Platforms />
    </main>

    <footer className="lp-footer">
      <div><Brand /><span>Secrets workflow for modern teams.</span></div>
      <nav aria-label="Footer"><a href={DOCS}>Docs</a><a href={GITHUB}>GitHub</a><Link href="/auth">Sign in</Link></nav>
    </footer>
  </div>;
}
