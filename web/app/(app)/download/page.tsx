import type { Metadata } from "next";
import Link from "next/link";
import Brand from "@/components/brand";
import ThemeToggle from "@/components/theme-toggle";
import Platforms from "./platforms";

const DOCS = "https://docs.envisecrets.com";
const GITHUB = "https://github.com/shellhaki/envi";

export const metadata: Metadata = {
  title: "Download Envi",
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
        <h1>Get Envi</h1>
        <p>
          The Mac app puts your secrets a keystroke away: press <kbd>⌥⌘E</kbd> in any app, type a name and press
          Return to copy it. The CLI runs your apps with their secrets on any system.
        </p>
      </div>

      <Platforms />

      <div className="download-steps">
        <h2>First open on a Mac</h2>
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
    </main>

    <footer className="lp-footer">
      <div><Brand /><span>Secrets workflow for modern teams.</span></div>
      <nav><a href={DOCS}>Docs</a><a href={GITHUB}>GitHub</a><Link href="/auth">Sign in</Link></nav>
    </footer>
  </div>;
}
