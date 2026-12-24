"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { useNotify } from "@/components/toast";

// Email and push notifications for agent requests. On by default; the bell
// in the topbar always shows them.
export default function NotificationPreference({ kind, initial }: { kind: "email" | "push"; initial: boolean }) {
  const [enabled, setEnabled] = useState(initial);
  const [busy, setBusy] = useState(false);
  const notify = useNotify();
  async function change() {
    setBusy(true);
    try {
      await api("/me/notifications", { method: "PUT", body: JSON.stringify({ [kind]: !enabled }) });
      setEnabled(!enabled);
      if (kind === "push" && !enabled && "Notification" in window && Notification.permission === "default")
        void Notification.requestPermission().catch(() => 0);
      notify("Notification preference saved");
    } catch {
      notify("Could not save the notification preference. Try again.", "error");
    } finally {
      setBusy(false);
    }
  }
  return <button type="button" role="switch" className="switch" aria-checked={enabled}
    aria-label={kind === "email" ? "Email notifications" : "Push notifications"}
    disabled={busy} aria-busy={busy} onClick={change}><span /></button>;
}
