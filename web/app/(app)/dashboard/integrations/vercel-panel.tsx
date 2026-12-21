"use client";

import { Retry, Skeleton } from "../resource";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import Select from "@/components/select";
import { useConfirmation } from "@/components/confirmation";
import { useNotify } from "@/components/toast";
import { api } from "@/lib/api";

type Workspace = { id: string; name: string };
type Mapping = {
  id: string;
  org_id: string;
  installation: string;
  enabled: boolean;
  redeploy: boolean;
  target: "production" | "preview" | "development";
  environment_id: string;
  project_id: string;
  project: string;
  synced_at: string | null;
  deployment_id: string | null;
  error: string | null;
  pending: boolean;
};
type State = { configured: boolean; orgs: Workspace[]; mappings: Mapping[] };

export default function VercelPanel({ outcome }: { outcome?: string }) {
  const [data, setData] = useState<State>();
  const [org, setOrg] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [confirming, setConfirming] = useState(outcome === "confirm");
  const [next, setNext] = useState("");
  const notify = useNotify();
  const ask = useConfirmation();

  const refresh = useCallback(async () => {
    try {
      const response = await api<State>("/integrations/vercel");
      if (!Array.isArray(response?.orgs) || !Array.isArray(response?.mappings)) throw Error("Invalid Vercel settings.");
      setData(response);
      setLoadError("");
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Vercel settings unavailable.");
    }
  }, []);

  useEffect(() => {
    const initial = setTimeout(refresh, 0);
    const timer = setInterval(() => { if (!document.hidden) void refresh(); }, 12_000);
    return () => { clearTimeout(initial); clearInterval(timer); };
  }, [refresh]);

  async function change(body: object) {
    setBusy(true);
    try {
      await api("/integrations/vercel", { method: "POST", body: JSON.stringify(body) });
      await refresh();
    } catch (error) {
      notify(error instanceof Error ? error.message : "Vercel settings could not be saved.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function configure(mapping: Mapping, redeploy: boolean) {
    if ((!mapping.enabled || mapping.target === "production" && redeploy && !mapping.redeploy) && !await ask({
      title: `Sync ${mapping.target} secrets to Vercel?`,
      description: redeploy
        ? "Envi will send this environment’s saved values to Vercel and request a redeploy after successful changes."
        : "Envi will send this environment’s saved values to Vercel now and whenever they change.",
      action: "Enable sync", tone: mapping.target === "production" ? "warning" : "normal",
    })) return;
    await change({ action: "configure", mapping: mapping.id, enabled: true, redeploy });
  }

  async function connect() {
    setBusy(true);
    try {
      const response = await fetch("/vercel/complete", { method: "POST" });
      const reply = await response.json();
      if (!response.ok) throw new Error(reply.error || "Vercel could not be connected.");
      setNext(typeof reply.next === "string" && URL.canParse(reply.next) &&
        new URL(reply.next).origin === "https://vercel.com" ? reply.next : "");
      notify(`Imported ${reply.imported} Vercel project${reply.imported === 1 ? "" : "s"}`);
      await refresh();
    } catch (error) {
      notify(error instanceof Error ? error.message : "Vercel could not be connected.", "error");
    } finally {
      setConfirming(false);
      window.history.replaceState(null, "", "/dashboard/integrations");
      setBusy(false);
    }
  }

  if (loadError) return <Retry error={loadError} retry={refresh}/>;
  if (!data) return <Skeleton rows={2}/>;
  if (!data.configured) return <p>Vercel is disabled on this instance. An administrator must configure the integration.</p>;
  const workspace = data.orgs.find(item => item.id === org) ?? data.orgs[0];
  const links = data.mappings.filter(item => item.org_id === workspace?.id);
  const projects = [...new Map(links.map(item => [item.project_id, item])).values()];

  return (
    <div className="ig-vercel-panel">
      {projects.length > 0 && <p><strong>Connected to {workspace?.name}</strong> · {projects.length} linked {projects.length===1?"project":"projects"}</p>}
      {outcome === "error" && <p role="alert">The Vercel connection couldn’t be verified. Start the connection again from Envi.</p>}
      {confirming ? (
        <div className="ig-vercel-connect">
          <p>Import only the selected Vercel projects into the Envi workspace chosen at connection. You can enable sync separately for each environment.</p>
          <button type="button" className="button accent" disabled={busy} onClick={connect}>{busy ? "Connecting…" : "Import selected projects"}</button>
        </div>
      ) : workspace ? (
        <form method="post" action="/vercel/start" className="ig-vercel-connect">
          {data.orgs.length > 1 && <Select ariaLabel="Envi workspace" value={workspace.id}
            options={data.orgs.map(item => ({ value: item.id, label: item.name }))} onChange={setOrg} />}
          <input type="hidden" name="org" value={workspace.id} />
          <button className={projects.length?"button secondary":"button accent"}>{projects.length?"Connect another account":"Connect"}</button>
          {next && <a className="button secondary" href={next}>Return to Vercel</a>}
        </form>
      ) : <p>A workspace owner or administrator can connect Vercel.</p>}

      {projects.map(project => (
        <section key={project.project_id} className="ig-vercel-project">
          <h4>{project.project}</h4>
          {links.filter(link => link.project_id === project.project_id).map(link => (
            <form key={link.id + String(link.redeploy)} className="ig-vercel-env" onSubmit={(event) => {
              event.preventDefault();
              const redeploy = new FormData(event.currentTarget).has("redeploy");
              void configure(link, redeploy);
            }}>
              <div>
                <Link href={`/dashboard/secrets?project=${link.project_id}&environment=${link.environment_id}`}>
                  {link.target[0].toUpperCase() + link.target.slice(1)}
                </Link>
                <p>{link.synced_at ? "Last sync "+new Date(link.synced_at).toLocaleString() : "No successful sync yet"}</p>
                <p role={link.error ? "status" : undefined}>{link.error || (link.enabled
                  ? link.pending ? "Sync queued" : link.deployment_id ? "Synced · Redeploy requested" : link.synced_at ? "Synced" : "Awaiting first sync"
                  : "Sync off")}</p>
              </div>
              {link.target !== "development" && <label><input type="checkbox" name="redeploy" defaultChecked={link.redeploy} disabled={busy} /> Auto-redeploy</label>}
              <button className="button secondary" disabled={busy}>{link.enabled ? "Save settings" : "Enable sync"}</button>
              {link.enabled && <button type="button" className="button ghost" disabled={busy}
                onClick={() => change({ action: "configure", mapping: link.id, enabled: false, redeploy: false })}>Pause</button>}
              {link.error && link.pending && <button type="button" className="button ghost" disabled={busy}
                onClick={() => change({ action: "retry", mapping: link.id })}>Retry sync</button>}
            </form>
          ))}
        </section>
      ))}
      {[...new Set(links.map(link => link.installation))].map(installation => (
        <button key={installation} type="button" className="button ghost danger-text" disabled={busy} onClick={async () => {
          if (await ask({
            title: "Disconnect Vercel?",
            description: "Envi will stop syncing all environments linked to this installation. You can uninstall Envi from Vercel to revoke its access.",
            action: "Disconnect", tone: "danger",
          })) await change({ action: "disconnect", installation });
        }}>Disconnect Vercel · {links.filter(link => link.installation === installation).map(link => link.project).filter((name, i, items) => items.indexOf(name) === i).join(", ")}</button>
      ))}
    </div>
  );
}
