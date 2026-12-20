"use client";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Moon, Sun } from "@/components/icons";

// Shared store for the theme: every toggle instance subscribes to the same
// data-theme attribute, so all instances update together and the first
// client render already carries the correct label/pressed state instead of
// flipping after mount.
function subscribeTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-preference"] });
  return () => observer.disconnect();
}
const getThemeSnapshot = () => document.documentElement.dataset.theme === "dark";
const getServerThemeSnapshot = () => false;

const preference = () => document.documentElement.dataset.preference || "system";
function setTheme(value: string) {
  const root = document.documentElement;
  root.dataset.preference = value;
  root.dataset.theme = value === "system"
    ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
    : value;
  try {
    if (value === "system") localStorage.removeItem("envi_theme");
    else localStorage.setItem("envi_theme", value);
  } catch { /* The current tab still follows the selected mode. */ }
}

export function ThemePreference() {
  const selected = useSyncExternalStore(subscribeTheme, preference, () => "system");
  return <div role="group" aria-label="Theme" className="theme-options">
    {["System", "Light", "Dark"].map(label => (
      <button key={label} type="button" aria-pressed={selected === label.toLowerCase()}
        onClick={() => setTheme(label.toLowerCase())}>{label}</button>
    ))}
  </div>;
}

export default function ThemeToggle() {
  const dark = useSyncExternalStore(subscribeTheme, getThemeSnapshot, getServerThemeSnapshot);
  function toggle() {
    const next = document.documentElement.dataset.theme !== "dark";
    setTheme(next ? "dark" : "light");
  }
  return <button type="button" className="icon-button theme-toggle" onClick={toggle} aria-pressed={dark} aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}><Moon className="moon" aria-hidden="true" /><Sun className="sun" aria-hidden="true" /></button>;
}

/**
 * Mobile disclosure replacing the native details/summary menus, which
 * had no aria-expanded state and never closed after navigation. The button
 * carries aria-expanded/aria-controls; the panel closes on link activation,
 * on Escape (returning focus to the button) and on outside pointer-down.
 * The wrapper keeps the existing CSS class so the panel styling is unchanged.
 */
export function MobileMenu({
  className,
  label,
  panelId,
  panelLabel,
  trigger,
  children,
}: {
  className: string;
  label: string;
  panelId: string;
  panelLabel: string;
  trigger: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    }
    function onPointerDown(event: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  function onPanelClick(event: React.MouseEvent) {
    const anchor = (event.target as HTMLElement).closest("a");
    if (!anchor) return;
    setOpen(false);
    // Same-page hash: the focused link is about to unmount, which would drop
    // focus to <body>. Move it to the hash target once the panel is gone
    // (falling back to the menu button when the target cannot take focus).
    const href = anchor.getAttribute("href") ?? "";
    if (!href.startsWith("#") || href.length < 2) return;
    const rawId = href.slice(1);
    let id = rawId;
    try { id = decodeURIComponent(rawId); } catch {}
    const target = document.getElementById(id);
    requestAnimationFrame(() => {
      if (target?.isConnected) {
        target.focus({ preventScroll: true });
        if (document.activeElement === target) return;
      }
      buttonRef.current?.focus();
    });
  }

  return (
    <div className={className} data-open={open} ref={rootRef}>
      <button ref={buttonRef} type="button" aria-label={label} aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => setOpen((value) => !value)}>{trigger}</button>
      {open && <nav id={panelId} aria-label={panelLabel} onClick={onPanelClick}>{children}</nav>}
    </div>
  );
}
