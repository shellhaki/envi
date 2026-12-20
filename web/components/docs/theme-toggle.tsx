"use client";
import { useSyncExternalStore } from "react";
import { Moon, Sun } from "@/components/icons";

// The beforeInteractive script in the docs layout sets data-theme before
// first paint, so reading it as the client snapshot gives the correct
// name/pressed state right after hydration instead of after an effect.
function subscribeToTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}
function getThemeSnapshot() {
  return document.documentElement.dataset.theme === "dark";
}
function getServerThemeSnapshot() {
  return false;
}
export default function ThemeToggle() {
  const dark = useSyncExternalStore(subscribeToTheme, getThemeSnapshot, getServerThemeSnapshot);
  function toggle() {
    const next = document.documentElement.dataset.theme !== "dark";
    document.documentElement.dataset.theme = next ? "dark" : "light";
    try {
      localStorage.setItem("envi_theme", next ? "dark" : "light");
    } catch {
      // Storage restricted (private mode/quota): the attribute above
      // already applied the theme, so there is no state left stale.
    }
  }
  return (
    <button
      className="icon-button theme-toggle"
      onClick={toggle}
      aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
      aria-pressed={dark}
    >
      <Moon className="moon" aria-hidden="true" />
      <Sun className="sun" aria-hidden="true" />
    </button>
  );
}
