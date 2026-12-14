"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft, ArrowRight, ChevronDown, Menu, Search, X } from "lucide-react";
import Brand from "@/components/docs/brand";
import ThemeToggle from "@/components/docs/theme-toggle";
import { SITE_URL, docsNav, findDoc } from "@/lib/docs-nav";
import { CLOUD_URL } from "@/lib/site";

type Heading = { id: string; text: string };

export default function DocsShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const doc = findDoc(pathname);
  const [navOpen, setNavOpen] = useState(false);
  const [headings, setHeadings] = useState<Heading[]>([]);
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [activeId, setActiveId] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  // The group the open page sits in, shown above the title as orientation.
  const group = docsNav.find((g) => g.pages.some((p) => p.slug === doc?.page.slug))?.group;

  // Build the "on this page" list from what actually rendered, rather than
  // duplicating each page's outline in the nav config. The headings are
  // external (DOM) state, so this reads them after paint rather than setting
  // state synchronously in the effect body.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const found: Heading[] = [];
      document.querySelectorAll<HTMLHeadingElement>(".doc-body h2").forEach((h) => {
        if (!h.id) h.id = h.textContent?.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") ?? "";
        found.push({ id: h.id, text: h.textContent ?? "" });
      });
      setHeadings(found);
    });
    return () => cancelAnimationFrame(frame);
  }, [pathname]);

  // Highlights the section being read in the right rail, the way Linear's
  // "on this page" follows the scroll.
  useEffect(() => {
    const heads = Array.from(document.querySelectorAll<HTMLElement>(".doc-body h2[id]"));
    if (!heads.length) { setActiveId(""); return; }
    const seen = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActiveId(e.target.id);
      },
      { rootMargin: "-72px 0px -75% 0px" },
    );
    heads.forEach((h) => seen.observe(h));
    return () => seen.disconnect();
  }, [pathname]);

  // Code blocks get a copy button, the way Linear's do. The blocks are plain
  // MDX output, so buttons attach after paint and come off on navigation.
  useEffect(() => {
    const cleanups: (() => void)[] = [];
    for (const pre of Array.from(document.querySelectorAll<HTMLElement>(".doc-body pre"))) {
      pre.classList.add("has-copy");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "doc-copy-btn";
      btn.title = "Copy code";
      btn.setAttribute("aria-label", "Copy code block");
      btn.textContent = "Copy";
      const onClick = async () => {
        try {
          await navigator.clipboard.writeText(pre.innerText);
        } catch {
          return;
        }
        btn.textContent = "Copied";
        setTimeout(() => { btn.textContent = "Copy"; }, 1200);
      };
      btn.addEventListener("click", onClick);
      pre.appendChild(btn);
      cleanups.push(() => { btn.removeEventListener("click", onClick); btn.remove(); });
    }
    return () => { cleanups.forEach((fn) => fn()); };
  }, [pathname]);

  // Cmd/Ctrl+K jumps to the sidebar filter from anywhere on the page.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        const t = e.target as HTMLElement;
        if (t.tagName === "INPUT" || t.tagName === "TEXTAREA") return;
        e.preventDefault();
        setNavOpen(true);
        searchRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Filtering narrows every group at once; a group with no matches hides.
  const q = query.trim().toLowerCase();
  const groups = docsNav
    .map((g) => ({
      ...g,
      pages: g.pages.filter(
        (p) => !q || p.title.toLowerCase().includes(q) || p.description.toLowerCase().includes(q),
      ),
    }))
    .filter((g) => g.pages.length);
  // Searching forces every matching group open; collapsing only applies at rest.
  const shut = (name: string) => q.length === 0 && collapsed.includes(name);
  function toggleGroup(name: string) {
    setCollapsed((prev) => (prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]));
  }

  const sidebar = (
    <nav className="docs-nav">
      <div className="docs-search">
        <Search />
        <input
          ref={searchRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search docs"
          aria-label="Search docs"
        />
        {q ? <button className="docs-search-clear" onClick={() => setQuery("")} aria-label="Clear search"><X /></button> : <kbd>⌘K</kbd>}
      </div>
      {groups.map((g) => (
        <div className="docs-nav-group" key={g.group}>
          <button className="docs-nav-toggle" onClick={() => toggleGroup(g.group)} aria-expanded={!shut(g.group)}>
            <span className="docs-nav-label">{g.group}</span>
            <ChevronDown className={shut(g.group) ? "shut" : undefined} />
          </button>
          {!shut(g.group) && g.pages.map((page) => (
            // Closing on click, rather than in an effect watching the route:
            // the drawer only ever opens from this nav, so this is the one
            // place it needs to close.
            <Link
              key={page.slug}
              href={page.slug}
              className={page.slug === doc?.page.slug ? "active" : undefined}
              onClick={() => setNavOpen(false)}
            >
              {page.title}
            </Link>
          ))}
        </div>
      ))}
      {q && !groups.length && <p className="docs-search-empty">No pages match &ldquo;{query.trim()}&rdquo;.</p>}
    </nav>
  );

  return (
    <div className="docs-page">
      <header className="docs-topbar">
        <div className="docs-topbar-left">
          <button className="docs-menu-button" onClick={() => setNavOpen((o) => !o)} aria-label="Toggle documentation menu">
            {navOpen ? <X /> : <Menu />}
          </button>
          <Brand />
          <span className="docs-badge">Docs</span>
        </div>
        <div className="docs-topbar-right">
          <a className="docs-topbar-link" href={SITE_URL}>Home</a>
          <a className="docs-topbar-link" href="https://github.com/shellhaki/envi" target="_blank" rel="noreferrer">GitHub</a>
          <ThemeToggle />
          <a className="button accent" href={`${CLOUD_URL}/dashboard`}>Envi Cloud</a>
        </div>
      </header>

      <div className="docs-shell">
        <aside className={`docs-sidebar${navOpen ? " open" : ""}`}>{sidebar}</aside>

        <main className="docs-main">
          <article className="doc-body">
            {doc && (
              <div className="doc-header">
                {group && <p className="doc-crumb">{group}</p>}
                <h1>{doc.page.title}</h1>
                <p>{doc.page.description}</p>
              </div>
            )}
            {children}
          </article>

          {doc && (doc.prev || doc.next) && (
            <nav className="doc-pager">
              {doc.prev
                ? <Link className="doc-pager-link prev" href={doc.prev.slug}><ArrowLeft /><span><small>Previous</small>{doc.prev.title}</span></Link>
                : <span />}
              {doc.next && <Link className="doc-pager-link next" href={doc.next.slug}><span><small>Next</small>{doc.next.title}</span><ArrowRight /></Link>}
            </nav>
          )}
        </main>

        <aside className="docs-toc">
          {headings.length > 0 && (
            <>
              <span className="docs-nav-label">On this page</span>
              {headings.map((h) => <a key={h.id} href={`#${h.id}`} className={h.id === activeId ? "active" : undefined}>{h.text}</a>)}
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
