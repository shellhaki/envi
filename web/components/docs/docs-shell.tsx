"use client";
import { useNotify } from "@/components/toast";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, ChevronDown, Copy, Menu, Search, X } from "@/components/icons";
import Brand from "@/components/docs/brand";
import TopicIcon from "./topic-icon";
import ThemeToggle from "@/components/theme-toggle";
import ProductMark from "@/components/product-mark";
import { DOCS_PRODUCTS, SITE_URL, docsNav, findDoc } from "@/lib/docs-nav";
import { AUTHENTICATOR_GITHUB_URL, AUTHENTICATOR_URL, CLOUD_URL, GITHUB_URL, ORG_URL, SIGN_IN_URL, VAULT_GITHUB_URL, VAULT_URL } from "@/lib/site";

type Heading = { id: string; text: string };

// The links at the top right follow the product you are reading about.
const LINKS = {
  vault: { code: VAULT_GITHUB_URL, app: VAULT_URL, label: "Open app" },
  authenticator: { code: AUTHENTICATOR_GITHUB_URL, app: AUTHENTICATOR_URL, label: "Open app" },
  secrets: { code: GITHUB_URL, app: `${CLOUD_URL}/dashboard`, label: "Envi Cloud" },
  none: { code: ORG_URL, app: SIGN_IN_URL, label: "Sign in" },
};

export function slugifyHeading(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

// github-slugger semantics: first heading keeps the slug, repeats get -1, -2…
// and an empty slug (punctuation-only / non-Latin text) falls back to "heading".
export function headingIdsFor(heads: { id: string; text: string }[]): string[] {
  const seen = new Set<string>();
  return heads.map((h) => {
    const base = h.id || slugifyHeading(h.text) || "heading";
    let id = base;
    let n = 0;
    while (seen.has(id)) { n += 1; id = `${base}-${n}`; }
    seen.add(id);
    return id;
  });
}

// Last heading at/above the observer band's bottom line (25% of the viewport,
// at least the 72px top offset). At page bottom the last heading wins even if
// it can never scroll into the band.
export function pickActiveHeadingId(heads: { id: string; top: number }[], viewportHeight: number, atBottom: boolean): string {
  if (!heads.length) return "";
  if (atBottom) return heads[heads.length - 1].id;
  const line = Math.max(72, viewportHeight * 0.25);
  let active = "";
  for (const h of heads) if (h.top <= line) active = h.id;
  return active;
}

export default function DocsShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const doc = findDoc(pathname);
  const [navOpen, setNavOpen] = useState(false);
  const [headings, setHeadings] = useState<Heading[]>([]);
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [activeId, setActiveId] = useState("");
  const [prevPathname, setPrevPathname] = useState(pathname);
  const searchRef = useRef<HTMLInputElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const tocRef = useRef<HTMLElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const notify = useNotify();
  const copyIcons = useRef<HTMLSpanElement>(null);
  // The group the open page sits in, shown above the title as orientation.
  const group = doc?.group.group;
  const product = doc?.group.product ?? null;
  const links = LINKS[product === "authenticator" || product === "secrets" ? product : "none"];

  // Adjust state during render (React's reset-on-prop-change pattern): DocsShell
  // persists in the layout, so clear the previous page's TOC/active heading and
  // close the drawer synchronously on navigation — pager links and back/forward
  // included — instead of leaving them rendered until the rAF scan completes.
  if (prevPathname !== pathname) {
    setPrevPathname(pathname);
    setHeadings([]);
    setActiveId("");
    setNavOpen(false);
  }

  // Build the "on this page" list from what actually rendered, rather than
  // duplicating each page's outline in the nav config. The headings are
  // external (DOM) state, so this reads them after paint rather than setting
  // state synchronously in the effect body.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const found: Heading[] = [];
      const els = Array.from(document.querySelectorAll<HTMLHeadingElement>(".doc-body h2, .doc-body h3"));
      const ids = headingIdsFor(els.map((h) => ({ id: h.id, text: h.textContent ?? "" })));
      els.forEach((h, i) => {
        h.id = ids[i];
        // Only h2s go in the TOC (and the IntersectionObserver below keys off
        // h2[id]); h3s still get ids so deep links to them resolve.
        if (h.tagName === "H2") found.push({ id: ids[i], text: h.textContent ?? "" });
      });
      setHeadings(found);
      // Deep link: MDX headings render id-less, so the browser's initial
      // anchor lookup already failed by the time ids exist above. Scroll to
      // the hash target once ids are assigned (scroll-margin-top in CSS
      // keeps it clear of the sticky topbar).
      const hash = window.location.hash;
      if (hash.length > 1) {
        let targetId = hash.slice(1);
        try { targetId = decodeURIComponent(targetId); } catch { /* keep the raw hash */ }
        document.getElementById(targetId)?.scrollIntoView({ behavior: "instant" as ScrollBehavior, block: "start" });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [pathname]);

  // Highlights the section being read in the right rail, the way Linear's
  // "on this page" follows the scroll.
  useEffect(() => {
    const heads = Array.from(document.querySelectorAll<HTMLElement>(".doc-body h2[id]"));
    if (!heads.length) { queueMicrotask(() => setActiveId("")); return; }
    const recompute = () => {
      const atBottom = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
      setActiveId(pickActiveHeadingId(heads.map((h) => ({ id: h.id, top: h.getBoundingClientRect().top })), window.innerHeight, atBottom));
    };
    const seen = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) setActiveId(e.target.id);
          else recompute();
        }
      },
      { rootMargin: "-72px 0px -75% 0px" },
    );
    heads.forEach((h) => seen.observe(h));
    // Once on observe: a load scrolled mid-page (or at the bottom, where the
    // last heading may never enter the band) gets the right highlight at once.
    queueMicrotask(recompute);
    return () => seen.disconnect();
  }, [headings]);

  // Code blocks get a copy button, the way Linear's do. The blocks are plain
  // MDX output, so buttons attach after paint and come off on navigation.
  useEffect(() => {
    const cleanups: (() => void)[] = [];
    const timers = new Map<HTMLButtonElement, ReturnType<typeof setTimeout>>();
    const setBtnLabel = (btn: HTMLButtonElement, label: string) => {
      const icon = copyIcons.current?.querySelector('[data-copy-state="' + label + '"]');
      btn.replaceChildren(icon?.cloneNode(true) ?? label);
      btn.title = label === "Copy" ? "Copy code" : label;
      btn.setAttribute("aria-label", label === "Copy" ? "Copy code block" : label);
    };
    const restoreSoon = (btn: HTMLButtonElement, ms: number) => {
      const prev = timers.get(btn);
      if (prev) clearTimeout(prev);
      timers.set(btn, setTimeout(() => {
        timers.delete(btn);
        setBtnLabel(btn, "Copy");
      }, ms));
    };
    const decorate = (pre: HTMLElement) => {
      if (pre.querySelector(":scope > .doc-copy-btn")) return;
      pre.classList.add("has-copy");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "doc-copy-btn";
      setBtnLabel(btn, "Copy");
      const onClick = async () => {
        const clone = pre.cloneNode(true) as HTMLElement;
        clone.querySelector(".doc-copy-btn")?.remove();
        try {
          await navigator.clipboard.writeText(clone.innerText || clone.textContent || "");
        } catch {
          setBtnLabel(btn, "Failed");
          restoreSoon(btn, 4000);
          notify("Copy failed. Select the code and copy manually.", "error");
          return;
        }
        setBtnLabel(btn, "Copied");
        restoreSoon(btn, 1200);
        notify("Copied code block.");
      };
      btn.addEventListener("click", onClick);
      pre.appendChild(btn);
      cleanups.push(() => { btn.removeEventListener("click", onClick); btn.remove(); });
    };
    document.querySelectorAll<HTMLElement>(".doc-body pre").forEach(decorate);
    // Content mounted after this effect ran (e.g. a <pre> revealed by opening
    // an Accordion, which only mounts its children when open) still needs a
    // copy button. Appending our own button re-triggers the observer, but a
    // button is neither a <pre> nor contains one, so that terminates.
    const article = document.querySelector<HTMLElement>(".doc-body");
    const observer = article ? new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const node of Array.from(m.addedNodes)) {
          if (!(node instanceof Element)) continue;
          if (node.matches("pre")) decorate(node as HTMLElement);
          node.querySelectorAll("pre").forEach((p) => decorate(p as HTMLElement));
        }
      }
    }) : null;
    if (article && observer) observer.observe(article, { childList: true, subtree: true });
    return () => {
      observer?.disconnect();
      timers.forEach((t) => clearTimeout(t));
      timers.clear();
      cleanups.forEach((fn) => fn());
    };
  }, [pathname, notify]);

  // Cmd/Ctrl+K jumps to the sidebar filter from anywhere on the page.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        const t = e.target as HTMLElement;
        if (t.tagName === "INPUT" || t.tagName === "TEXTAREA") return;
        e.preventDefault();
        // Only open drawer state where the drawer exists (<=760px); on desktop
        // the sidebar is already visible, so just focus its search.
        if (window.matchMedia("(max-width: 760px)").matches) setNavOpen(true);
        else searchRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Focus after the drawer becomes display:block (at <=760px it is
  // display:none until navOpen renders), so the synchronous focus in the
  // Cmd/Ctrl+K handler above would be a no-op on mobile.
  useEffect(() => {
    if (!navOpen) return;
    const frame = requestAnimationFrame(() => searchRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [navOpen]);

  // Mobile drawer: while open at <=760px, keep Tab inside the drawer plus
  // its topbar toggle, inert the reading column behind it and every other
  // topbar control (Brand/Home/GitHub/Theme/Envi Cloud sit between the menu
  // button and the sidebar in DOM order, so forward Tab from the toggle
  // would otherwise leak to them), restoring all on close. Escape closes it
  // and returns focus to the toggle only where that button is visible; above
  // 760px it is display:none, so
  // focus is left where it is instead of dropping to <body>.
  useEffect(() => {
    if (!navOpen) return;
    const media = window.matchMedia("(max-width: 760px)");
    const headerControls = headerRef.current
      ? Array.from(headerRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        )).filter((el) => el !== menuButtonRef.current)
      : [];
    const behind = [...headerControls, mainRef.current, tocRef.current].filter((el): el is HTMLElement => el !== null);
    const applyInert = () => {
      for (const el of behind) {
        if (media.matches) el.setAttribute("inert", "");
        else el.removeAttribute("inert");
      }
      // Resizing past the breakpoint must not leave armed drawer state
      // behind to spring open again when shrinking back to mobile.
      if (!media.matches) setNavOpen(false);
    };
    applyInert();
    media.addEventListener("change", applyInert);
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setNavOpen(false);
        if (media.matches) menuButtonRef.current?.focus();
        return;
      }
      if (e.key !== "Tab" || !media.matches) return;
      const focusable: HTMLElement[] = [];
      if (menuButtonRef.current) focusable.push(menuButtonRef.current);
      if (sidebarRef.current) {
        focusable.push(...Array.from(sidebarRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        )));
      }
      const visible = focusable.filter((el) => el.getClientRects().length > 0);
      if (!visible.length) { e.preventDefault(); return; }
      const first = visible[0];
      const last = visible[visible.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey && (active === first || !visible.includes(active as HTMLElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !visible.includes(active as HTMLElement))) {
        e.preventDefault();
        first.focus();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      media.removeEventListener("change", applyInert);
      for (const el of behind) el.removeAttribute("inert");
    };
  }, [navOpen]);

  // The sidebar holds one product. Searching looks through all of them; a group with no matches hides.
  const q = query.trim().toLowerCase();
  const groups = docsNav
    .filter((g) => q || g.product === product)
    .map((g) => ({
      ...g,
      id: `${g.product}-${g.group}`,
      name: q && g.product ? `${DOCS_PRODUCTS.find((p) => p.id === g.product)?.name}: ${g.group}` : g.group,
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
        <div className="docs-nav-group" key={g.id}>
          <button className="docs-nav-toggle" onClick={() => toggleGroup(g.id)} aria-expanded={!shut(g.id)}>
            <span className="docs-nav-label">{g.name}</span>
            <ChevronDown className={shut(g.id) ? "shut" : undefined} />
          </button>
          {!shut(g.id) && g.pages.map((page) => (
            // Closing on click too, though the pathname render-reset above
            // also closes it — that covers pager links and back/forward.
            <Link
              key={page.slug}
              href={page.slug}
              className={page.slug === doc?.page.slug ? "active" : undefined}
              aria-current={page.slug === doc?.page.slug ? "page" : undefined}
              onClick={() => setNavOpen(false)}
            >
              <TopicIcon href={page.slug} />{page.title}
            </Link>
          ))}
        </div>
      ))}
      {!q && !product && DOCS_PRODUCTS.map((p) => (
        <Link key={p.id} href={p.href} className="docs-nav-product" onClick={() => setNavOpen(false)}><ProductMark id={p.id} />{p.name}</Link>
      ))}
      {q && !groups.length && <p className="docs-search-empty">No pages match &ldquo;{query.trim()}&rdquo;.</p>}
    </nav>
  );

  return (
    <div className="docs-page">
      <span ref={copyIcons} hidden>
        <Copy data-copy-state="Copy" /><Check data-copy-state="Copied" /><X data-copy-state="Failed" />
      </span>
      <header ref={headerRef} className="docs-topbar">
        <div className="docs-topbar-left">
          <button ref={menuButtonRef} className="docs-menu-button" onClick={() => setNavOpen((o) => !o)} aria-expanded={navOpen} aria-controls="docs-sidebar" aria-label={navOpen ? "Close documentation menu" : "Open documentation menu"}>
            {navOpen ? <X /> : <Menu />}
          </button>
          <Brand />
          <span className="docs-badge">Docs</span>
        </div>
        <button className="docs-topbar-search" onClick={() => { if (window.matchMedia("(max-width: 760px)").matches) setNavOpen(true); else searchRef.current?.focus(); }} aria-label="Search documentation">
          <Search /><span>Search documentation…</span><kbd>⌘K</kbd>
        </button>
        <div className="docs-topbar-right">
          <a className="docs-topbar-link" href={SITE_URL}>Home</a>
          <a className="docs-topbar-link" href={links.code} target="_blank" rel="noreferrer">GitHub</a>
          <ThemeToggle />
          <a className="button accent" href={links.app}>{links.label}</a>
        </div>
      </header>

      <nav className="docs-tabs" aria-label="Documentation sections">
        {[{ id: null, name: "Overview", href: "/" }, ...DOCS_PRODUCTS].map((p) => (
          <Link key={p.href} href={p.href} className={p.id === product ? "active" : undefined} aria-current={p.id === product ? "true" : undefined}>{p.name}</Link>
        ))}
      </nav>
      <div className="docs-shell">
        {navOpen && <div className="docs-scrim" aria-hidden="true" onClick={() => {
          setNavOpen(false);
          menuButtonRef.current?.focus();
        }} />}
        <aside ref={sidebarRef} id="docs-sidebar" className={`docs-sidebar${navOpen ? " open" : ""}`}>{sidebar}</aside>

        <main ref={mainRef} className="docs-main">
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

        {headings.length > 0 && (
          <aside ref={tocRef} className="docs-toc">
            <span className="docs-nav-label">On this page</span>
            {headings.map((h) => <a key={h.id} href={`#${h.id}`} className={h.id === activeId ? "active" : undefined} aria-current={h.id === activeId ? "true" : undefined}>{h.text}</a>)}
          </aside>
        )}
      </div>
    </div>
  );
}
