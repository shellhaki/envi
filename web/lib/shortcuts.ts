// Sidebar keyboard shortcut: a bare B toggles the rail. Anything you type in
// is left alone, and modifier combinations belong to the browser.

type Press = {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  target?: unknown;
};

const TYPING = "input, textarea, select, [contenteditable]:not([contenteditable=false]), [data-shortcut=ignore]";

export function shouldToggleSidebar(e: Press): boolean {
  if (e.key !== "b" && e.key !== "B") return false;
  if (e.metaKey || e.ctrlKey || e.altKey) return false;
  const el = e.target as { closest?: (selector: string) => unknown } | null | undefined;
  if (typeof el?.closest !== "function") return true;
  return !el.closest(TYPING);
}

// shouldOpenPalette says whether a keydown opens the command palette: Cmd/Ctrl+K
// outside anything you type in. It ignores IME composing and key repeat, and
// yields to editors, terminals and the browser's own chords.
export function shouldOpenPalette(e: {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  target?: unknown;
}): boolean {
  if (e.key !== "k" && e.key !== "K") return false;
  if (e.repeat || e.isComposing || e.altKey || e.shiftKey) return false;
  const mod = e.metaKey || e.ctrlKey;
  if (!mod || (e.metaKey && e.ctrlKey)) return false;
  const el = e.target as { closest?: (selector: string) => unknown } | null | undefined;
  if (typeof el?.closest !== "function") return true;
  return !el.closest("input, textarea, select, [contenteditable]:not([contenteditable=false]), [data-shortcut=ignore]");
}

export function toggleSidebarState(): "collapsed" | "expanded" {
  const root = document.documentElement;
  const next = root.dataset.sidebar === "collapsed" ? "expanded" : "collapsed";
  root.dataset.sidebar = next;
  try {
    localStorage.setItem("envi_sidebar", next);
  } catch {}
  return next;
}
