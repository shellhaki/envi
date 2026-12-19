export type AgencyWebsite = {
  id: string;
  name: string;
  domain: string;
  live_url: string;
  admin_url: string;
  renewal_date: string | null;
  support_email: string;
};

export type AgencyClient = {
  id: string;
  name: string;
  contact_name: string;
  contact_email: string;
  sites: AgencyWebsite[];
};

export function filterClients(clients: AgencyClient[], query: string) {
  const term = query.trim().toLowerCase();
  return clients.filter(client =>
    [client.name, client.contact_name, client.contact_email, ...client.sites.map(site => site.domain)]
      .some(field => field.toLowerCase().includes(term)),
  );
}

export type HandoffFields = Omit<AgencyWebsite, "id"> & { client_name: string };

export type WebsiteDraft = AgencyWebsite & {
  client_id: string;
  client_name: string;
  revision: number;
  publication: {
    revision: number;
    published_at: string;
    snapshot: HandoffFields;
  } | null;
};
