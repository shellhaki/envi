"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";

type Place = { environment_id: string; environment: string; is_production: boolean; project: string };
export type Command = Place & {
  id: string; agent_id: string; agent: string; command: string; description: string;
  secret_names: string[]; changed_files: string[]; reason: string;
};
export type Missing = Place & { id: string; agent_id: string; agent: string; names: string[]; project_id: string };
export type Access = { id: string; agent_id: string; agent: string; reason: string; wants: string };
export type Approvals = { commands: Command[]; secrets: Missing[]; access: Access[]; push: boolean };

const none: Approvals = { commands: [], secrets: [], access: [], push: false };

// useApprovals keeps everything waiting for this person fresh while the page is visible.
export function useApprovals() {
  const [data, setData] = useState<Approvals | null>(null);
  const [error, setError] = useState(false);
  const refresh = useCallback(async () => {
    try {
      setData(await api<Approvals>("/me/approvals", { cache: "no-store" }));
      setError(false);
    } catch {
      setError(true);
    }
  }, []);
  useEffect(() => {
    const visible = () => { if (!document.hidden) void refresh(); };
    void Promise.resolve().then(refresh);
    const timer = setInterval(visible, 15000);
    document.addEventListener("visibilitychange", visible);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", visible); };
  }, [refresh]);
  return { ...(data ?? none), loaded: !!data, error, refresh };
}
