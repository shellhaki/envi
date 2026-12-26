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

export function shouldToggleSidebar(press: Press): boolean {
  if (press.key !== "b" && press.key !== "B") return false;
  if (press.metaKey || press.ctrlKey || press.altKey) return false;
  const target = press.target as { closest?: (selector: string) => unknown } | null | undefined;
  if (typeof target?.closest !== "function") return true;
  return !target.closest(TYPING);
}

// shouldOpenPalette says whether a keydown opens the command palette: Cmd/Ctrl+K
// outside anything you type in. It ignores IME composing and key repeat, and
// yields to editors, terminals and the browser's own chords.
export function shouldOpenPalette(press: {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  target?: unknown;
}): boolean {
  if (press.key !== "k" && press.key !== "K") return false;
  if (press.repeat || press.isComposing || press.altKey || press.shiftKey) return false;
  const modifierHeld = press.metaKey || press.ctrlKey;
  if (!modifierHeld || (press.metaKey && press.ctrlKey)) return false;
  const target = press.target as { closest?: (selector: string) => unknown } | null | undefined;
  if (typeof target?.closest !== "function") return true;
  return !target.closest(TYPING);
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
