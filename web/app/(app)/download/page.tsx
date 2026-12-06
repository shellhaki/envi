import type { Metadata } from "next";
import Link from "next/link";
import Brand from "@/components/brand";
import ThemeToggle from "@/components/theme-toggle";

const DOCS = "https://docs.envisecrets.com";
const GITHUB = "https://github.com/shellhaki/envi";
// The install Worker sends this to the newest Envi.dmg on GitHub Releases.
const DMG = "https://install.envisecrets.com/desktop";

export const metadata: Metadata = {
  title: "Download Envi for Mac",
  description: "A menu bar panel and a window for your secrets. Find a secret and copy it from any app with Option-Command-E.",
};

export default function Download() {
  return <div className="site-page">
    <header className="site-header">
      <div className="site-header-inner">
        <Brand />
        <nav><Link href="/">Home</Link><a href={DOCS}>Docs</a><Link href="/changelog">Changelog</Link></nav>
        <div className="header-actions"><ThemeToggle /><Link className="button primary" href="/auth">Sign in</Link></div>
      </div>
    </header>

    <main className="changelog download">
      <div className="changelog-head">
        <span className="kicker">Download</span>
        <h1>Envi for Mac</h1>
        <p>
          A menu bar panel and a window for your secrets. Press <kbd>⌥⌘E</kbd> in any app, type a name and press
          Return to copy it. Everything the dashboard does is in the window too, and it updates itself.
        </p>
        <div className="download-actions">
          <a className="button accent large" href={DMG}>Download for Mac</a>
          <span>Apple silicon and Intel · macOS 10.15 or later · free</span>
        </div>
      </div>

      <div className="download-steps">
        <h2>First open</h2>
        <p>
          Envi for Mac isn&rsquo;t notarized by Apple yet, so macOS asks you to confirm it once. The app is
          open source; you can read every line on <a href={GITHUB}>GitHub</a>.
        </p>
        <ol>
          <li>Open <code>Envi.dmg</code> and drag Envi into Applications.</li>
          <li>Open Envi. When macOS says it can&rsquo;t check it, choose Done.</li>
          <li>Open System Settings, then Privacy &amp; Security, and choose Open Anyway next to Envi.</li>
          <li>Sign in with your browser. The envi CLI on this Mac signs in at the same time.</li>
        </ol>
      </div>

      <div className="download-steps">
        <h2>From the terminal</h2>
        <p>With the CLI installed, <code>envi desktop</code> opens the app, or tells you where to get it.</p>
      </div>
    </main>

    <footer className="lp-footer">
      <div><Brand /><span>Secrets workflow for modern teams.</span></div>
      <nav><a href={DOCS}>Docs</a><a href={GITHUB}>GitHub</a><Link href="/auth">Sign in</Link></nav>
    </footer>
  </div>;
}
