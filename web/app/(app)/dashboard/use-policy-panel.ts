import { useEffect, useState } from "react";
import { useNotify } from "@/components/toast";

type API = <T>(path: string, init?: RequestInit) => Promise<T>;
type Policy = { configured: boolean; pending: unknown[]; connections: unknown[]; receipts: unknown[]; policies: unknown[] };

// Retire the current read when writing a policy. A successful write is final
// even if the subsequent refresh fails, so a private credential can be cleared.
export function usePolicyPanel<T extends Policy>(api: API, env: string, resource: "proxy" | "minted") {
  const url = "/environments/" + env + "/" + resource;
  const [data, setData] = useState<T>();
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [attempt, retry] = useState(0);
  const notify = useNotify();

  useEffect(() => {
    if (busy) return;
    let active = true;
    let pending = false;
    async function refresh() {
      if (document.hidden || pending || !active) return;
      pending = true;
      try {
        const result = await api<T & { mints?: unknown[]; secret_names?: unknown[] }>(url);
        if (!active) return;
        const lists = [result.pending, result.policies, result.connections, result.receipts,
          resource === "proxy" ? result.secret_names : result.mints];
        if (typeof result.configured !== "boolean" || !lists.every(Array.isArray)) {
          throw new Error("Incomplete policy data");
        }
        setData(result);
        setLoadError("");
      } catch (error) {
        if (!active) return;
        const denied = (error as {status?: number}).status === 403;
        if (denied) setData(undefined);
        setLoadError(denied ? "You don’t have access to these policies." : "Couldn’t load policies for this environment.");
      } finally {
        pending = false;
      }
    }
    void refresh();
    const timer = setInterval(refresh, 15000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [api, attempt, busy, resource, url]);

  async function post(body: object, done: string) {
    if (busy) return false;
    setBusy(true);
    try {
      await api(url, { method: "POST", body: JSON.stringify(body) });
      notify(done);
      return true;
    } catch (error) {
      notify((error as Error).message || "Request failed", "error");
      return false;
    } finally {
      setBusy(false);
      retry(n => n + 1);
    }
  }

  return { data, busy, loadError, retry: () => retry(n => n + 1), post };
}
