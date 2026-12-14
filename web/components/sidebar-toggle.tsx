"use client";
import { useEffect } from "react";
import { ChevronLeft } from "lucide-react";
import { shouldToggleSidebar, toggleSidebarState } from "@/lib/shortcuts";

/**
 * Collapses the sidebar to an icon rail. State lives on the <html> element
 * and in localStorage, matching ThemeToggle — an inline script in the root
 * layout applies it before first paint so a collapsed rail never flashes
 * open on load. The arrow flips via CSS off that same attribute. A bare B
 * does the same, everywhere except inside something you type in.
 */
export default function SidebarToggle() {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (shouldToggleSidebar(event)) toggleSidebarState();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  return (
    <button className="sidebar-edge-toggle" onClick={toggleSidebarState} aria-label="Toggle sidebar" title="Toggle sidebar (B)">
      <ChevronLeft />
    </button>
  );
}
