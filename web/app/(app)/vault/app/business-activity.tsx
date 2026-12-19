"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { BusinessLoading } from "./business-controls";
import { businessHref, permissions, useBusinessData, type Permission } from "./business-data";

const actions = {
  invite_sent: "Invitation sent",
  invite_accepted: "Invitation accepted",
  invite_canceled: "Invitation canceled",
  group_created: "Group created",
  group_joined: "Added to group",
  group_left: "Removed from group",
  access_granted: "Vault access granted",
  access_revoked: "Vault access revoked",
  login_reveal: "Login revealed",
  offboarded: "Employee offboarded",
} as const;

type Event = {
  id: string;
  action: keyof typeof actions;
  occurred_at: string;
  actor_email: string | null;
  contact_email: string | null;
  group_name: string | null;
  vault_name: string | null;
  vault_id: string | null;
  permission: Permission | null;
  item_title: string | null;
};

type Page = { events: Event[]; next_before: string | null };
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function EventRow({ event, company }: { event: Event; company: string }) {
  const details = [event.contact_email, event.group_name, event.item_title, event.permission && permissions[event.permission]].filter(Boolean);
  return <li className="vb-activity-event">
    <div>
      <strong>{actions[event.action]}</strong>
      {(details.length > 0 || event.vault_id) && <div className="vb-activity-detail">
        {details.join(" · ")}
        {event.vault_id && <>{details.length > 0 && " · "}<a href={businessHref(company, event.vault_id)}>{event.vault_name}</a></>}
      </div>}
      <div className="vb-activity-actor">By {event.actor_email ?? "Former account"}</div>
    </div>
    <time dateTime={event.occurred_at}>{dateFormat.format(new Date(event.occurred_at))}</time>
  </li>;
}

function ActivityFeed({ first, company, endpoint }: { first: Page; company: string; endpoint: string }) {
  const [older, setOlder] = useState<Page>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const cursor = older ? older.next_before : first.next_before;

  async function loadOlder() {
    if (!cursor || busy) return;
    setBusy(true);
    setError("");
    try {
      const page = await api<Page>(endpoint + "?" + new URLSearchParams({ before: cursor }), { cache: "no-store" });
      setOlder(previous => ({ events: [...(previous?.events ?? []), ...page.events], next_before: page.next_before }));
    } catch {
      setError("Could not load older activity. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!first.events.length) return <p>No activity yet.</p>;
  return <>
    <ol className="vb-activity-events" aria-label="Activity events">
      {[...first.events, ...(older?.events ?? [])].map(event => <EventRow key={event.id} event={event} company={company} />)}
    </ol>
    {error && <p className="form-error" role="alert">{error}</p>}
    {cursor && <button className="button secondary" type="button" disabled={busy} onClick={() => void loadOlder()}>
      {busy ? "Loading…" : "Load older activity"}
    </button>}
  </>;
}

export default function BusinessActivity({ company, path }: { company: string; path: string }) {
  const endpoint = path + "/activity";
  const { data, error, reload } = useBusinessData<Page>(endpoint);

  return <section className="vw-panel vb-section vb-activity" aria-labelledby="vb-activity">
    <h2 id="vb-activity">Company activity</h2>
    <p>Review invitations, access changes, login reveals and offboarding.</p>
    {data
      ? <ActivityFeed first={data} endpoint={endpoint} company={company} />
      : <BusinessLoading error={error && { ...error, message: error.signedOut ? error.message : "Could not load company activity." }}
          next={businessHref(company, undefined, "activity")} retry={reload} />}
  </section>;
}
