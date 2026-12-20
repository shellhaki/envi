"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import WebsiteDetail from "./website-detail";
import ClientDetail from "./client-detail";
import ClientEditor from "./client-editor";
import ClientIndex from "./client-index";
import type { AgencyClient } from "./client-data";
import { workspaceHref, type Workspace } from "./workspaces";

type Result = { clients: AgencyClient[] } | { error: string; signIn: boolean };

export default function AgencyClients({ workspace, clientId, websiteId }: {
  workspace: Workspace; clientId?: string; websiteId?: string;
}) {
  return websiteId
    ? <WebsiteDetail key={websiteId} id={websiteId} workspace={workspace} />
    : <AgencyClientList workspace={workspace} clientId={clientId} />;
}

function AgencyClientList({ workspace, clientId }: { workspace: Workspace; clientId?: string }) {
  const [result, setResult] = useState<Result>();
  const [attempt, retry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api<AgencyClient[]>("/vault/clients", { signal: controller.signal, cache: "no-store" })
      .then(clients => { if (!controller.signal.aborted) setResult({ clients }); })
      .catch((error: Error & { status?: number }) => {
        if (!controller.signal.aborted) {
          setResult({ error: error.status === 401 ? "Sign in with your Envi account to see your agency clients." : "Could not load clients.", signIn: error.status === 401 });
        }
      });
    return () => controller.abort();
  }, [attempt]);

  if (!result || "error" in result) return <>
    <div className="vw-page-head"><div><h1>Clients</h1><p className="vw-description">Find a client’s websites and contacts.</p></div></div>
    <div className="vw-empty vw-state-panel">
      <h2>{!result ? "Loading clients" : result.signIn ? "Sign in to continue" : "Couldn't load clients"}</h2>
      {!result ? <p role="status">One moment…</p> : <>
        <p role="alert">{result.error}</p>
        {result.signIn
          ? <a className="button accent" href={"/auth?next=" + encodeURIComponent("/vault/app" + workspaceHref(workspace, "clients", clientId))}>Sign in to Envi</a>
          : <button type="button" className="button secondary" onClick={() => { setResult(undefined); retry(n => n + 1); }}>Try again</button>}
      </>}
    </div>
  </>;

  const client = result.clients.find(item => item.id === clientId);
  if (client) return <ClientDetail client={client} workspace={workspace} onWebsiteSaved={site => {
    setResult(previous => previous && "clients" in previous ? {
      clients: previous.clients.map(item => item.id === client.id ? { ...item, sites: [...item.sites, site] } : item),
    } : previous);
  }} />;

  if (clientId) return <>
    <div className="vw-page-head"><h1>Client unavailable</h1></div>
    <div className="vw-empty vw-state-panel">
      <h2>Not in this agency</h2>
      <p>This client could not be found in your agency.</p>
      <a className="button secondary" href={workspaceHref(workspace, "clients")}>Back to clients</a>
    </div>
  </>;

  return <>
    <div className="vw-page-head">
      <div><h1>Clients</h1><p className="vw-description">Find a client’s websites and contacts.</p></div>
      <ClientEditor kind="client" onSaved={saved => { window.location.assign(workspaceHref(workspace, "clients", saved.id)); }} />
    </div>
    <ClientIndex workspace={workspace} records={result.clients} />
  </>;
}
