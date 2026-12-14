"use client";
import { useEffect, useMemo, useRef, useState } from "react";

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
    for (const key of s.keys.slice(0, 60)) {
      items.push({ id: `copy:${key}`, section: "Secrets", label: key, hint: "Copy name", keywords: `copy key name ${key}`, run: () => s.onCopyKey(key) });
    }
  }
  return items;
}

function matches(item: PaletteItem, query: string): boolean {
  const hay = `${item.section} ${item.label} ${item.keywords ?? ""}`.toLowerCase();
  return query.toLowerCase().split(/\s+/).every((word) => word === "" || hay.includes(word));
}

export default function Palette({ open, onClose, source }: { open: boolean; onClose: () => void; source: PaletteSource }) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => buildPaletteItems(source).filter((item) => matches(item, query)), [source, query]);
  const groups = useMemo(() => {
    const out: { section: string; items: { item: PaletteItem; index: number }[] }[] = [];
    rows.forEach((item, index) => {
      const last = out[out.length - 1];
      if (last && last.section === item.section) last.items.push({ item, index });
      else out.push({ section: item.section, items: [{ item, index }] });
    });
    return out;
  }, [rows]);
  const activeId = rows[Math.min(active, Math.max(0, rows.length - 1))]?.id;

  // Closing forgets the query, so every opening starts clean.
  function close() {
    setQuery("");
    setActive(0);
    onClose();
  }
  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);
  // Keep the highlighted row in view when arrowing through a long list.
  useEffect(() => {
    list.current?.querySelectorAll<HTMLElement>(".palette-item")[active]?.scrollIntoView({ block: "nearest" });
  }, [active ]);

  // A new query highlights from the top; a stale index points at the wrong row.
  function onQuery(value: string) {
    setQuery(value);
    setActive(0);
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === "Escape") { e.stopPropagation(); close(); return; }
    if (rows.length === 0) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (e.key === "ArrowDown" ? i + 1 : i - 1 + rows.length) % rows.length);
    } else if (e.key === "Enter") {
      const item = rows[active];
      if (item) { close(); item.run(); }
    }
  }

  if (!open) return null;
  return (
    <div className="palette-backdrop" onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette">
        <input
          ref={input}
          className="palette-input"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={onKey}
          placeholder="Go to, switch, create, copy…"
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={activeId}
          aria-label="Command palette"
        />
        <div className="palette-footer" aria-hidden="true"><span><kbd>↑↓</kbd> move</span><span><kbd>↵</kbd> select</span><span><kbd>esc</kbd> close</span></div>
        <div className="palette-list" role="listbox" id="palette-list" ref={list} aria-label="Matches">
          {rows.length === 0 && <div className="palette-empty">No matches. Try a page, project, environment or secret name.</div>}
          {groups.map((group) => (
            <div key={group.section}>
              <div className="palette-section">{group.section}</div>
              {group.items.map(({ item, index }) => (
                <button
                  type="button"
                  key={item.id}
                  id={item.id}
                  className="palette-item"
                  role="option"
                  aria-selected={index === active}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => { close(); item.run(); }}
                >
                  <span>{item.label}</span>
                  {item.hint && <span className="palette-hint">{item.hint}</span>}
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
