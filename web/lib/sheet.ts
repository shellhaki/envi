// leave wraps a dialog's close so the open sheet slides out before React removes it.
// Single-flight: a second leave supersedes the pending one (timer cleared,
// generation bumped), so done can never fire twice or after a newer sheet opens.
let pendingTimer: ReturnType<typeof setTimeout> | undefined;
let generation = 0;
export function leave(done: () => void): () => void {
  return () => {
    const backdrop = typeof document === "undefined" ? null : document.querySelector<HTMLElement>(".dialog-backdrop:not(.leaving)");
    if (!backdrop || matchMedia("(prefers-reduced-motion: reduce)").matches) return done();
    backdrop.classList.add("leaving");
    const gen = ++generation;
    if (pendingTimer) clearTimeout(pendingTimer);
    pendingTimer = setTimeout(() => {
      pendingTimer = undefined;
      if (gen === generation) done();
    }, LEAVE_MS);
  };
}

// Matches the sheet-out animation in globals.css.
export const LEAVE_MS = 220;
