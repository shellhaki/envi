"use client";
import { useEffect, useState } from "react";
import { ChevronLeft } from "@/components/icons";
import { shouldToggleSidebar, toggleSidebarState } from "@/lib/shortcuts";

/**
 * Collapses the sidebar to an icon rail. State lives on the <html> element
 * and in localStorage, matching ThemeToggle — an inline script in the root
 * layout applies it before first paint so a collapsed rail never flashes
 * open on load. The arrow flips via CSS off that same attribute. A bare B
 * does the same, everywhere except inside something you type in.
 *
 * collapsed mirrors that <html> attribute (synced on mount and via a
 * MutationObserver, so the B shortcut is announced too) and is exposed as
 * aria-expanded with a label that names the action the press will take.
 */
export default function SidebarToggle() {
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    const sync = () => setCollapsed(document.documentElement.dataset.sidebar === "collapsed");
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-sidebar"] });
    function onKeyDown(event: KeyboardEvent) {
      if (shouldToggleSidebar(event)) toggleSidebarState();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      observer.disconnect();
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  function onClick() {
    toggleSidebarState();
    setCollapsed(document.documentElement.dataset.sidebar === "collapsed");
  }

  return (
    <button type="button" className="sidebar-edge-toggle" onClick={onClick} aria-expanded={!collapsed} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} title="Toggle sidebar (B)">
      <ChevronLeft aria-hidden="true" />
    </button>
  );
}
