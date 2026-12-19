"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronRight, Globe2, Search } from "lucide-react";
import { filterClients, type AgencyClient } from "./client-data";
import { workspaceHref, type Workspace } from "./workspaces";

export default function ClientIndex({ workspace, records }: { workspace: Workspace; records: AgencyClient[] }) {
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const clients = filterClients(records, query);

  useEffect(() => {
    const focus = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        search.current?.focus();
      }
    };
    window.addEventListener("keydown", focus);
    return () => window.removeEventListener("keydown", focus);
  }, []);

  return <section className="vw-panel vw-client-index" aria-label="Agency clients">
    <div className="vw-toolbar">
      <div className="vw-search">
        <Search aria-hidden="true" />
        <input ref={search} type="search" aria-label="Search clients" placeholder="Search clients" value={query}
          onChange={event => setQuery(event.currentTarget.value)} aria-keyshortcuts="Meta+K Control+K" />
        <kbd aria-hidden="true">⌘ K</kbd>
      </div>
      <span role="status">{clients.length === records.length
        ? `${clients.length} clients` : `${clients.length} of ${records.length} clients`}</span>
    </div>
    {clients.length ? <ul className="vw-client-list">
      {clients.map(client => <li key={client.id}>
        <a className="vw-client-row" href={workspaceHref(workspace, "clients", client.id)}>
          <span className="vw-client-initial" aria-hidden="true">{client.name.split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase()}</span>
          <span className="vw-client-name"><strong>{client.name}</strong><small>{client.contact_name || client.contact_email || "No contact added"}</small></span>
          <span className="vw-client-sites"><Globe2 aria-hidden="true" />{client.sites.length} {client.sites.length === 1 ? "website" : "websites"}</span>
          <ChevronRight aria-hidden="true" />
        </a>
      </li>)}
    </ul> : <div className="vw-empty">
      <h2>{records.length ? "No matching clients" : "No clients yet"}</h2>
      <p>{records.length ? "Search by a client, contact or website domain." : "Add a client to start saving website details."}</p>
      {records.length > 0 && <button type="button" className="button secondary" onClick={() => { setQuery(""); search.current?.focus(); }}>Clear search</button>}
    </div>}
  </section>;
}
