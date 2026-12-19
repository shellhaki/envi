"use client";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, ChevronRight, Clock, Layers, Plug, RefreshCw, Search, UploadCloud, X } from "lucide-react";
import { leave } from "@/lib/sheet";

/*
  Integrations: the destinations Envi syncs secrets to. Managed sync has not
  shipped yet, so both destinations are "Coming soon" and say how to send
  secrets today (the CLI for Workers, Copy all elsewhere) — no connected
  accounts are invented here. When a sync API exists, load() swaps its local
  data for the fetch; the loading, error, and empty branches below already
  cover that shape.
*/

type LoadState = "loading" | "ready" | "error";
type StatusFilter = "all" | "coming-soon";
type Destination = {
  id: string;
  name: string;
  subtitle: string;
  status: "coming-soon";
  icon: ReactNode;
  searchText: string;
  summary: ReactNode;
  detail: ReactNode;
};

const STATUS_LABEL: Record<Destination["status"], string> = { "coming-soon": "Coming soon" };

const DESTINATIONS: Destination[] = [
  {
    id: "cloudflare-workers",
    name: "Cloudflare Workers",
    subtitle: "Sync secrets to a Worker",
    status: "coming-soon",
    icon: <Layers />,
    searchText: "cloudflare workers worker cli push sync deploy",
    summary: <>Sync this environment straight to your Worker. Run it today from the CLI: <span className="val">envi workers push</span>.</>,
    detail: <>
      <p>Managed sync is not available yet. Push this environment to your Worker from the CLI today:</p>
      <p className="integrations-command"><span className="val">envi workers push</span></p>
      <p>When managed sync ships, its connection status will show here.</p>
    </>,
  },
  {
    id: "more-destinations",
    name: "More destinations",
    subtitle: "Vercel, Netlify, and GitHub Actions",
    status: "coming-soon",
    icon: <UploadCloud />,
    searchText: "vercel netlify github actions paste copy all deploy platform",
    summary: <>Vercel, Netlify, and GitHub Actions syncs are on the way. Until then, paste the whole environment with Copy all.</>,
    detail: <>
      <p>Syncs for Vercel, Netlify, and GitHub Actions are on the way.</p>
      <p>Until then, paste the whole environment into your deployment platform from the <Link href="/dashboard/secrets">Secrets page</Link> with Copy all.</p>
    </>,
  },
];

export default function IntegrationsPage() {
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [selected, setSelected] = useState<Destination>();
  const searchRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  // Local destinations resolve on the next frame, the same shape the
  // dashboard's fetches use, so the skeleton shows instead of a blank flash.
  const load = useCallback(() => {
    setLoadState("loading");
    const frame = requestAnimationFrame(() => setLoadState("ready"));
    return () => cancelAnimationFrame(frame);
  }, []);
  // Mount: loadState already starts at "loading", so the effect only schedules the ready frame.
  useEffect(() => {
    const frame = requestAnimationFrame(() => setLoadState("ready"));
    return () => cancelAnimationFrame(frame);
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return DESTINATIONS.filter((d) => {
      if (statusFilter !== "all" && d.status !== statusFilter) return false;
      if (!q) return true;
      return `${d.name} ${d.subtitle} ${d.searchText}`.toLowerCase().includes(q);
    });
  }, [query, statusFilter]);

  const searching = query.trim() !== "" || statusFilter !== "all";
  const activeCount = (query.trim() ? 1 : 0) + (statusFilter !== "all" ? 1 : 0);
  const statusText = loadState === "loading"
    ? "Loading integrations"
    : loadState === "error"
      ? "Integrations failed to load."
      : query.trim()
        ? filtered.length
          ? `${filtered.length} integration${filtered.length === 1 ? "" : "s"} match "${query.trim()}"`
          : `No integrations match "${query.trim()}"`
        : `${filtered.length} integration${filtered.length === 1 ? "" : "s"}`;

  function openDestination(destination: Destination, trigger: HTMLButtonElement) {
    triggerRef.current = trigger;
    setSelected(destination);
  }

  const closeSheet = useCallback(() => {
    leave(() => {
      setSelected(undefined);
      triggerRef.current?.focus();
    })();
  }, []);

  useEffect(() => {
    if (!selected) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { closeSheet(); return; }
      if (e.key !== "Tab" || !dialogRef.current) return;
      const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled])")).filter((el) => el.tabIndex >= 0);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!dialogRef.current.contains(document.activeElement)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, closeSheet]);

  function clearFilters() {
    setQuery("");
    setStatusFilter("all");
    searchRef.current?.focus();
  }

  return <main className="product-page integrations-page" id="main-content" tabIndex={-1}>
    <nav aria-label="Breadcrumb">
      <ol className="integrations-breadcrumb">
        <li>Workspace</li>
        <li aria-current="page">Integrations</li>
      </ol>
    </nav>

    <header className="page-title">
      <div>
        <h1>Integrations</h1>
        <p>Connect tools that need project secrets.</p>
      </div>
    </header>

    {loadState !== "error" && <div className="integrations-toolbar">
      <label className="field integrations-search-field" htmlFor="integration-search">
        <span>Search integrations</span>
        <span className="panel-search integrations-search"><Search aria-hidden /><input ref={searchRef} id="integration-search" type="search" placeholder="Search integrations" value={query} onChange={(e) => setQuery(e.target.value)} disabled={loadState === "loading"} /></span>
      </label>
      <label className="field integrations-filter-field" htmlFor="integration-status-filter">
        <span>Status{activeCount > 0 && <span className="badge">{activeCount}</span>}</span>
        <select id="integration-status-filter" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as StatusFilter)} disabled={loadState === "loading"}>
          <option value="all">All statuses</option>
          <option value="coming-soon">Coming soon</option>
        </select>
      </label>
    </div>}

    <p className="sr-only" role="status" aria-live="polite">{statusText}</p>

    <section className="panel integrations-panel">
      {loadState === "loading" && <div className="integration-list integration-grid" role="status" aria-label="Loading integrations">
        {[0, 1].map((i) => <div key={i} className="skeleton-card integrations-skeleton" aria-hidden="true"><span className="skeleton" /><span className="skeleton" /></div>)}
      </div>}

      {loadState === "error" && <div className="integrations-error" role="alert">
        <span className="integrations-error-icon" aria-hidden="true"><AlertTriangle /></span>
        <div>
          <strong>Integrations failed to load.</strong>
          <p>Check your connection and try again.</p>
        </div>
        <button type="button" className="button secondary" onClick={() => { load(); }}><RefreshCw aria-hidden />Try again</button>
      </div>}

      {loadState === "ready" && filtered.length === 0 && <div className="empty integrations-empty">
        <div className="empty-icon"><Plug aria-hidden /></div>
        {searching ? <>
          <strong>{query.trim() ? <>No integrations match &quot;{query.trim()}&quot;</> : "No integrations match these filters"}</strong>
          <p>Try a different search, or clear the search and filters to see every destination.</p>
          <button type="button" className="button secondary" onClick={clearFilters}>Clear search and filters</button>
        </> : <>
          <strong>No integrations yet</strong>
          <p>Add one to sync secrets to an external tool.</p>
        </>}
      </div>}

      {loadState === "ready" && filtered.length > 0 && <div className="integration-list integration-grid" id="integration-destinations">
        {filtered.map((d) => <article key={d.id} className="integration-card integrations-card">
          <div className="proj-icon" aria-hidden="true">{d.icon}</div>
          <div>
            <h2>
              <button type="button" className="integrations-card-title" onClick={(e) => openDestination(d, e.currentTarget)} aria-haspopup="dialog">
                {d.name}<ChevronRight aria-hidden />
              </button>
            </h2>
            <p>{d.summary}</p>
            <p className="integrations-card-status">
              <span className="badge pending"><Clock aria-hidden />{STATUS_LABEL[d.status]}</span>
              <span>Not connected yet</span>
            </p>
          </div>
        </article>)}
      </div>}
    </section>

    {selected && <div className="dialog-backdrop" onMouseDown={closeSheet}>
      <div ref={dialogRef} className="dialog integrations-sheet" role="dialog" aria-modal="true" aria-labelledby="integration-sheet-title" onMouseDown={(e) => e.stopPropagation()}>
        <header>
          <div>
            <h2 id="integration-sheet-title">{selected.name}</h2>
            <p className="dialog-sub">{selected.subtitle}</p>
          </div>
          <button ref={closeRef} type="button" className="integrations-sheet-close" onClick={closeSheet} aria-label={`Close ${selected.name} details`}><X aria-hidden /></button>
        </header>
        <p className="integrations-card-status integrations-sheet-status">
          <span className="badge pending"><Clock aria-hidden />{STATUS_LABEL[selected.status]}</span>
          <span>Not connected yet</span>
        </p>
        <div className="integrations-sheet-body">{selected.detail}</div>
        <div className="dialog-actions">
          <button type="button" className="button secondary" onClick={closeSheet}>Close</button>
          <Link className="button primary" href="/dashboard/secrets">Open secrets</Link>
        </div>
      </div>
    </div>}
  </main>;
}
