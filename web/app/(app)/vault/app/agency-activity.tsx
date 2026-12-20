"use client";

import { useEffect, useRef, useState } from "react";
import { Ban, ChevronRight, Clipboard, Eye, Link2, Mail, Radio, Unlink } from "@/components/icons";
import { api } from "@/lib/api";
import { workspaceHref, type Workspace } from "./workspaces";

const actions = {
  published: { label: "Handoff published", icon: Radio },
  invite_sent: { label: "Invitation sent", icon: Mail },
  invite_revoked: { label: "Invitation revoked", icon: Ban },
  login_shared: { label: "Login shared", icon: Link2 },
  login_unshared: { label: "Login sharing removed", icon: Unlink },
  login_reveal: { label: "Reveal authorized", icon: Eye },
  login_copy: { label: "Copy authorized", icon: Clipboard },
} as const;

type Event = {
  id: string;
  action: keyof typeof actions;
  website_id: string;
  client_id: string;
  website_name: string;
  client_name: string;
  contact_email: string | null;
  login_label: string | null;
  revision: number | null;
  occurred_at: string;
};

type ActivityPage = { events: Event[]; next_before: string | null };

const eventTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function ActivityRow({ event, workspace }: { event: Event; workspace: Workspace }) {
  const { label, icon: Icon } = actions[event.action];
  const clientAction = event.action === "login_copy" || event.action === "login_reveal";
  const actor = clientAction ? event.contact_email : "Agency owner";

  return <li className="vw-activity-row">
    <div className="vw-event-action">
      <span className="vw-event-icon"><Icon aria-hidden="true" /></span>
      <div>
        <strong>{label}</strong>
        <span>{actor}{!clientAction && event.contact_email && <> → {event.contact_email}</>}</span>
        {event.login_label && <span>{event.login_label}</span>}
        {event.revision && <span>Revision {event.revision}</span>}
      </div>
    </div>
    <a className="vw-event-site" href={workspaceHref(workspace, "clients", event.client_id, event.website_id)}>
      <span><strong>{event.website_name}</strong><span>{event.client_name}</span></span>
      <ChevronRight aria-hidden="true" />
    </a>
    <time dateTime={event.occurred_at}>{eventTime.format(new Date(event.occurred_at))}</time>
  </li>;
}

export default function AgencyActivity({ workspace }: { workspace: Workspace }) {
  const [page, setPage] = useState<ActivityPage>();
  const [error, setError] = useState<{ message: string; signedOut?: boolean }>();
  const [attempt, retry] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const loading = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    api<ActivityPage>("/vault/activity", { signal: controller.signal, cache: "no-store" })
      .then(result => { if (!controller.signal.aborted) setPage(result); })
      .catch((failure: Error & { status?: number }) => {
        if (controller.signal.aborted) return;
        const signedOut = failure.status === 401;
        setError({ message: signedOut ? "Sign in to see your agency activity." : "Could not load activity.", signedOut });
      });
    return () => controller.abort();
  }, [attempt]);

  async function more() {
    if (!page?.next_before || loading.current) return;
    loading.current = true;
    setLoadingMore(true);
    setError(undefined);
    try {
      const result = await api<ActivityPage>(
        "/vault/activity?before=" + encodeURIComponent(page.next_before), { cache: "no-store" },
      );
      setPage({ ...result, events: [...page.events, ...result.events] });
    } catch {
      setError({ message: "Could not load older activity." });
    } finally {
      setLoadingMore(false);
      loading.current = false;
    }
  }

  return <>
    <h1>Activity</h1>
    <p className="vw-description">Review publication, invitations and access across your websites.</p>
    {error && <p role="alert" className="form-error">{error.message}</p>}
    {!page ? error ?
      error.signedOut
        ? <a className="button accent" href={"/auth?next=" + encodeURIComponent("/vault/app" + workspaceHref(workspace, "activity"))}>Sign in to Envi</a>
        : <button className="button secondary" type="button" onClick={() => { setError(undefined); retry(n => n + 1); }}>Try again</button>
      : <p role="status">Loading activity…</p> :
      <section className="vw-panel vw-activity" aria-label="Agency activity">
        {page.events.length ? <>
          <div className="vw-activity-columns" aria-hidden="true"><span>Event</span><span>Website</span><span>Time</span></div>
          <ol className="vw-activity-list">{page.events.map(event => <ActivityRow key={event.id} event={event} workspace={workspace} />)}</ol>
          {page.next_before && <div className="vw-activity-more">
            <button type="button" className="button secondary" disabled={loadingMore} onClick={() => void more()}>
              {loadingMore ? "Loading…" : "Load older activity"}
            </button>
          </div>}
        </> : <div className="vw-empty">
          <h2>No activity yet</h2>
          <p>Publishing a handoff or inviting a client will add an event here.</p>
        </div>}
      </section>}
  </>;
}
