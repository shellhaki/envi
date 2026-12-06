// leave wraps a dialog's close so the open sheet slides out before React removes it.
export function leave(done: () => void): () => void {
  return () => {
    const backdrop = typeof document === "undefined" ? null : document.querySelector<HTMLElement>(".dialog-backdrop:not(.leaving)");
    if (!backdrop || matchMedia("(prefers-reduced-motion: reduce)").matches) return done();
    backdrop.classList.add("leaving");
    setTimeout(done, LEAVE_MS);
  };
}

// Matches the sheet-out animation in globals.css.
export const LEAVE_MS = 220;
