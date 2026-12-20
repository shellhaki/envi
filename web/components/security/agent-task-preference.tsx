"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useNotify } from "@/components/toast";

export default function AgentTaskPreference({ initial }: { initial: boolean }) {
  const [enabled, setEnabled] = useState(initial);
  const [busy, setBusy] = useState(false);
  const notify = useNotify();
  const router = useRouter();
  async function change() {
    setBusy(true);
    try {
      await api("/me/agent-tasks", { method: "PUT", body: JSON.stringify({ enabled: !enabled }) });
      setEnabled(!enabled);
      notify("Agent preference saved");
      router.refresh();
    } catch {
      notify("Could not save the agent preference. Try again.", "error");
    } finally {
      setBusy(false);
    }
  }
  return <button type="button" role="switch" className="switch" aria-checked={enabled}
    aria-label="Allow tasks to use new secrets" aria-describedby="agent-task-note"
    disabled={busy} aria-busy={busy} onClick={change}><span /></button>;
}
