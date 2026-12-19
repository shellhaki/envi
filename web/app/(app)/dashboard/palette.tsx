"use client";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

// The command palette: Cmd/Ctrl+K from anywhere readable. One input filters
// pages, projects, environments and secret keys; Enter runs the highlighted
// row. Sections read as groups, never as one long list.

export type PaletteItem = {
  id: string;
  section: string;
  label: string;
  hint?: string;
  keywords?: string;
  run: () => void;
};

export type PaletteSource = {
  pages: { label: string; path: string; keywords?: string }[];
  projects: { id: string; name: string }[];
  envs: { id: string; name: string }[];
  projectId?: string;
  envId?: string;
  keys: string[];
  onGo: (path: string) => void;
  onProject: (id: string) => void;
  onEnv: (id: string) => void;
  onCreateSecret: () => void;
  onImport: () => void;
  onCopyKey: (key: string) => void;
};

// buildPaletteItems lists every row the palette can run, unfiltered: pages to
// go to, other projects and environments to switch to, and secret rows for the
// selected environment. The current project and environment are left out —
// switching to where you already are is noise.
export function buildPaletteItems(s: PaletteSource): PaletteItem[] {
  const items: PaletteItem[] = s.pages.map((p) => ({
    id: `go:${p.path}`,
    section: "Go to",
    label: p.label,
    keywords: p.keywords ?? `page open ${p.label}`,
    run: () => s.onGo(p.path),
  }));
  for (const p of s.projects) {
    if (p.id === s.projectId) continue;
    items.push({ id: `project:${p.id}`, section: "Project", label: p.name, keywords: `switch project ${p.name}`, run: () => s.onProject(p.id) });
  }
  for (const e of s.envs) {
    if (e.id === s.envId) continue;
    items.push({ id: `env:${e.id}`, section: "Environment", label: e.name, keywords: `switch environment ${e.name}`, run: () => s.onEnv(e.id) });
  }
  if (s.projectId) {
    items.push({ id: "secret:new", section: "Secrets", label: "New secret…", keywords: "add create secret plus", run: s.onCreateSecret });
    items.push({ id: "secret:import", section: "Secrets", label: "Import .env file…", keywords: "upload import dotenv file", run: s.onImport });
    // Every key, unfiltered: the render cap (visibleRows) bounds the DOM,
    // and filtering first would strand keys past position 60. The id is
    // URL-encoded so raw key text (spaces etc.) never becomes a DOM id.
    for (const key of s.keys) {
      items.push({ id: `copy:${encodeURIComponent(key)}`, section: "Secrets", label: key, hint: "Copy name", keywords: `copy key name ${key}`, run: () => s.onCopyKey(key) });
    }
  }
  return items;
}

// Matching runs on every keystroke, so everything per-item (the lowercased
// haystack) and per-query (the lowercased word list) is built once, in
// memos below, instead of being rebuilt for every item on every keystroke.
type IndexedItem = { item: PaletteItem; hay: string };
const EMPTY_ITEMS: PaletteItem[] = [];
const EMPTY_INDEXED: IndexedItem[] = [];

// Focus must land before the first paint after Cmd/Ctrl+K, or fast typists
// lose their first character to the frame between open and focus. The
// passive-effect fallback keeps server rendering free of the layout-effect
// warning; the palette is closed during SSR, so the swapped hook never
// changes the rendered output.
const useFocusEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

// Memoized so hovering or arrowing re-renders only the two rows whose
// active flag flips, not every visible row.
const PaletteRow = memo(function PaletteRow({
  item, index, isActive, onHover, onSelect,
}: {
  item: PaletteItem;
  index: number;
  isActive: boolean;
  onHover: (index: number) => void;
  onSelect: (item: PaletteItem) => void;
}) {
  return (
    <button
      type="button"
      id={`palette-item-${index}`}
      className="palette-item"
      role="option"
      tabIndex={-1}
      aria-selected={isActive}
      onMouseEnter={() => onHover(index)}
      onClick={() => onSelect(item)}
    >
      {isActive ? (
        <span className="palette-active-bar" aria-hidden="true" />
      ) : (
        <span className="palette-active-spacer" aria-hidden="true" />
      )}
      <span className="palette-label">{item.label}</span>
      {item.hint && <span className="palette-hint">{item.hint}</span>}
    </button>
  );
});

export default function Palette({ open, onClose, source }: { open: boolean; onClose: () => void; source: PaletteSource }) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  // Items are built only while open: a closed palette renders nothing, and
  // building (pages/projects/envs/keys plus a closure per row) on every
  // parent render just to return null is pure waste. Splitting the build
  // from the filter is what keeps keystrokes from rebuilding the source:
  // typing changes `query`, never `allItems`.
  const allItems = useMemo(() => (open ? buildPaletteItems(source) : EMPTY_ITEMS), [open, source]);
  const indexed = useMemo(
    () => (allItems === EMPTY_ITEMS ? EMPTY_INDEXED : allItems.map((item) => ({ item, hay: `${item.section} ${item.label} ${item.keywords ?? ""}`.toLowerCase() }))),
    [allItems],
  );
  const words = useMemo(() => query.toLowerCase().split(/\s+/).filter(Boolean), [query]);
  const rows = useMemo<PaletteItem[]>(() => {
    if (words.length === 0) return allItems;
    const out: PaletteItem[] = [];
    for (const { item, hay } of indexed) {
      if (words.every((word) => hay.includes(word))) out.push(item);
    }
    return out;
  }, [allItems, indexed, words]);
  const visibleRows = useMemo(() => rows.slice(0, 60), [rows]);
  const clamped = Math.min(active, Math.max(0, visibleRows.length - 1));
  const groups = useMemo(() => {
    const out: { section: string; items: { item: PaletteItem; index: number }[] }[] = [];
    visibleRows.forEach((item, index) => {
      const last = out[out.length - 1];
      if (last && last.section === item.section) last.items.push({ item, index });
      else out.push({ section: item.section, items: [{ item, index }] });
    });
    return out;
  }, [visibleRows]);
  // DOM ids are positional, never item ids: aria-activedescendant must
  // point at a single valid token even when a label carries spaces.
  const activeId = visibleRows[clamped] ? `palette-item-${clamped}` : undefined;

  // Closing forgets the query, so every opening starts clean, and focus
  // returns to the element that opened the palette.
  const close = useCallback(() => {
    setQuery("");
    setActive(0);
    const target = returnFocus.current;
    onClose();
    if (target && document.contains(target)) target.focus();
  }, [onClose]);
  useFocusEffect(() => {
    if (!open) return;
    const el = document.activeElement;
    returnFocus.current = el instanceof HTMLElement && el !== document.body ? el : null;
    input.current?.focus();
  }, [open]);
  // Keep the highlighted row in view when arrowing through a long list.
  // The row id is positional, so it can be queried directly instead of
  // collecting every row; "instant" keeps the row in view on the same
  // frame as the keypress (the stylesheet's smooth scrolling would
  // otherwise make the list chase the highlight).
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`#palette-item-${clamped}`)?.scrollIntoView({ block: "nearest", behavior: "instant" as ScrollBehavior });
  }, [activeId, clamped]);

  // A new query highlights from the top; a stale index points at the wrong row.
  function onQuery(value: string) {
    setQuery(value);
    setActive(0);
  }

  // Stable row callbacks: memoized rows re-render only when their own
  // item/index/active flag changes, not on every hover or arrow press.
  const hoverRow = useCallback((index: number) => setActive(index), []);
  const selectRow = useCallback((item: PaletteItem) => { close(); item.run(); }, [close]);

  function trapTab(e: React.KeyboardEvent) {
    e.preventDefault();
    const panelEl = panel.current;
    if (!panelEl) return;
    const focusable = Array.from(
      panelEl.querySelectorAll<HTMLElement>('input, button:not([tabindex="-1"]), [href], [tabindex]:not([tabindex="-1"])'),
    ).filter((el) => !el.hasAttribute("disabled"));
    const first = focusable[0] ?? input.current;
    const last = focusable[focusable.length - 1] ?? input.current;
    if (!first || !last) return;
    if (e.shiftKey) (document.activeElement === first ? last : first).focus();
    else (document.activeElement === last ? first : last).focus();
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === "Escape") { e.stopPropagation(); close(); return; }
    if (e.key === "Tab") { trapTab(e); return; }
    if (visibleRows.length === 0) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const len = visibleRows.length;
      setActive(e.key === "ArrowDown" ? (clamped + 1) % len : (clamped - 1 + len) % len);
    } else if (e.key === "Enter") {
      const item = visibleRows[clamped];
      if (item) selectRow(item);
    }
  }

  // Keys from a palette row (focusable by click) or anywhere else inside
  // the panel never reach the input's handler, so the panel traps Tab,
  // closes on Escape and moves with the arrows too. Enter/Space are left
  // to a focused row's native click so a press runs its item exactly once.
  function onPanelKey(e: React.KeyboardEvent) {
    if ((e.target as HTMLElement) === input.current) return;
    if (e.key === "Escape") { e.stopPropagation(); close(); }
    else if (e.key === "Tab") trapTab(e);
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") onKey(e);
  }

  if (!open) return null;
  return (
    <div className="palette-backdrop" onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div
        className="palette"
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onKeyDown={onPanelKey}
        onPointerDown={() => { if (document.activeElement !== input.current) input.current?.focus(); }}
      >
        <div className="palette-input-wrap">
          <input
            ref={input}
            className="palette-input"
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            onKeyDown={onKey}
            placeholder="Go to, switch, create, copy…"
            role="combobox"
            aria-haspopup="listbox"
            aria-autocomplete="list"
            aria-expanded="true"
            aria-controls={visibleRows.length > 0 ? "palette-list" : undefined}
            aria-activedescendant={activeId}
            aria-label="Command palette"
          />
          <span className="palette-live" role="status" aria-live="polite">{rows.length} matches</span>
        </div>
        {visibleRows.length === 0 ? (
          <div role="status" className="palette-empty">No matches. Try a page, project, environment or secret name.</div>
        ) : (
          <div className="palette-list" role="listbox" id="palette-list" ref={list} aria-label="Matches">
            {groups.map((group) => (
              <div key={group.section} role="group" aria-label={group.section}>
                <div className="palette-section" role="presentation">{group.section}</div>
                {group.items.map(({ item, index }) => (
                  <PaletteRow key={item.id} item={item} index={index} isActive={index === clamped} onHover={hoverRow} onSelect={selectRow} />
                ))}
              </div>
            ))}
          </div>
        )}
        {rows.length > 60 && (
          <div className="palette-empty palette-truncated">Showing first 60 — keep typing to narrow results</div>
        )}
        <div className="palette-footer" aria-hidden="true"><span><kbd>↑↓</kbd> move</span><span><kbd>↵</kbd> select</span><span><kbd>esc</kbd> close</span></div>
      </div>
    </div>
  );
}
