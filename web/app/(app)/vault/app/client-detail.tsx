import { ArrowLeft, Globe2, Mail } from "@/components/icons";
import ClientEditor from "./client-editor";
import type { AgencyClient, AgencyWebsite } from "./client-data";
import { workspaceHref, type Workspace } from "./workspaces";

export default function ClientDetail({ client, workspace, onWebsiteSaved }: {
  client: AgencyClient; workspace: Workspace; onWebsiteSaved: (site: AgencyWebsite) => void;
}) {
  return <>
    <a className="vw-back" href={workspaceHref(workspace, "clients")}><ArrowLeft aria-hidden="true" />Clients</a>
    <div className="vw-page-head">
      <h1>{client.name}</h1>
      <ClientEditor kind="website" clientId={client.id} onSaved={onWebsiteSaved} />
    </div>
    <div className="vw-detail">
      <section className="vw-panel" aria-labelledby="vw-sites">
        <h2 id="vw-sites">Websites</h2>
        {client.sites.length ? <ul>
          {client.sites.map(site => <li className="vw-record" key={site.id}>
            <Globe2 aria-hidden="true" />
            <div className="vw-site-fields">
              <strong><a href={workspaceHref(workspace, "clients", client.id, site.id)}>{site.name}</a></strong><span>{site.domain}</span>
              {site.live_url && <a href={site.live_url}>Open website</a>}
              {site.admin_url && <a href={site.admin_url}>Open admin dashboard</a>}
              {site.renewal_date && <span>Domain renewal · {site.renewal_date}</span>}
              {site.support_email && <a href={`mailto:${site.support_email}`}>{site.support_email}</a>}
            </div>
          </li>)}
        </ul> : <p className="vw-panel-note">No websites yet.</p>}
      </section>
      <section className="vw-panel" aria-labelledby="vw-contacts">
        <h2 id="vw-contacts">Contact</h2>
        {client.contact_name || client.contact_email ? <div className="vw-record"><Mail aria-hidden="true" />
          <div>{client.contact_name && <strong>{client.contact_name}</strong>}{client.contact_email && <span>{client.contact_email}</span>}</div>
        </div> : <p className="vw-panel-note">No contact added.</p>}
      </section>
    </div>
  </>;
}
