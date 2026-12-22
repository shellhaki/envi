"use client";

import { useEffect, useState } from "react";
import { useNotify } from "@/components/toast";

// Only the opt-in is durable. Never persist request metadata on the device.
export function ApprovalAlerts({ ids }: { ids: string[] }) {
  const notify = useNotify();
  const [enabled, setEnabled] = useState(false);
  const [supported, setSupported] = useState(false);
  const [seen] = useState(() => new Set<string>());
  useEffect(() => {
    const available = "Notification" in window && "serviceWorker" in navigator && window.isSecureContext;
    void Promise.resolve().then(() => {
      setSupported(available);
      if (available && Notification.permission === "granted") {
        try { setEnabled(localStorage.getItem("envi-approval-alerts") === "on"); } catch {}
      }
    });
  }, []);
  useEffect(() => {
    if (!enabled) return;
    const fresh = ids.filter(id => !seen.has(id));
    if (!fresh.length) return;
    fresh.forEach(id => seen.add(id));
    void navigator.serviceWorker.ready.then(registration => registration.showNotification("Envi", {
      body: "An agent request needs review. Open the approval inbox.",
      tag: "envi-approvals",
    })).catch(() => notify("Could not show the approval alert.", "error"));
  }, [ids, enabled, seen, notify]);
  if (!supported) return null;
  return <button type="button" className="button secondary" aria-pressed={enabled}
    title="Browser notifications while the Agents page is active"
    onClick={async () => {
      try {
        if (!enabled) {
          if (await Notification.requestPermission() !== "granted") {
            notify("Allow notifications in browser settings to receive alerts.", "error");
            return;
          }
          await navigator.serviceWorker.register("/approval-alerts.js");
        }
        localStorage.setItem("envi-approval-alerts", enabled ? "off" : "on");
        setEnabled(!enabled);
        notify(enabled ? "Approval alerts off" : "Alerts on while Agents is open and active");
      } catch { notify("This browser could not enable alerts.", "error"); }
    }}>{enabled ? "Alerts on" : "Enable alerts"}</button>;
}
