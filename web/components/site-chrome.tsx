import Link from "next/link";
import Brand from "@/components/brand";
import ThemeToggle from "@/components/theme-toggle";

const DOCS = "https://docs.envisecrets.com";
const GITHUB = "https://github.com/shellhaki/envi";

// The header and footer of the public pages (the changelog and the blog).
export function SiteHeader() {
  return <header className="site-header">
    <div className="site-header-inner">
      <Brand />
      <nav><Link href="/">Home</Link><Link href="/blog">Blog</Link><a href={DOCS}>Docs</a><a href={GITHUB}>GitHub</a></nav>
      <div className="header-actions"><ThemeToggle /><Link className="button primary" href="/auth">Sign in</Link></div>
    </div>
  </header>;
}

export function SiteFooter() {
  return <footer className="lp-footer">
    <div><Brand /><span>Secrets workflow for modern teams.</span></div>
    <nav><a href={DOCS}>Docs</a><Link href="/blog">Blog</Link><Link href="/changelog">Changelog</Link><a href={GITHUB}>GitHub</a><Link href="/auth">Sign in</Link></nav>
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
