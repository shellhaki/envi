"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDownAZ, ArrowUpAZ, ChevronRight, Globe2, Search } from "@/components/icons";
import { filterClients, type AgencyClient } from "./client-data";
import { workspaceHref, type Workspace } from "./workspaces";

export default function ClientIndex({ workspace, records }: { workspace: Workspace; records: AgencyClient[] }) {
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const [descending, setDescending] = useState(false);
  const SortIcon = descending ? ArrowUpAZ : ArrowDownAZ;
  const clients = filterClients(records, query).sort((a, b) =>
    a.name.localeCompare(b.name, "en", { numeric: true }) * (descending ? -1 : 1));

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
        ? `${clients.length} ${clients.length === 1 ? "client" : "clients"}` : `${clients.length} of ${records.length} clients`}</span>
      <button type="button" className="button secondary" aria-label={descending ? "Sort clients A to Z" : "Sort clients Z to A"}
        onClick={() => setDescending(value => !value)}><SortIcon aria-hidden="true" />{descending ? "Z–A" : "A–Z"}</button>
    </div>
    {clients.length ? <ul className="vw-client-list">
      <li className="vw-columns" aria-hidden="true"><span>Client</span><span>Contact</span><span>Websites</span></li>
      {clients.map(client => <li key={client.id}>
        <a className="vw-client-row" href={workspaceHref(workspace, "clients", client.id)}>
          <span className="vw-client-initial" data-tone={client.id.charCodeAt(0) % 3} aria-hidden="true">{client.name.split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase()}</span>
          <span className="vw-client-name"><strong>{client.name}</strong></span>
          <span className="vw-contact">{client.contact_name || client.contact_email || "No contact added"}</span>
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
