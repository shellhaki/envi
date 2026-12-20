"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Globe2 } from "@/components/icons";
import { api } from "@/lib/api";
import type { HandoffFields, WebsiteDraft } from "./client-data";
import ClientEditor from "./client-editor";
import WebsiteInvites from "./website-invites";
import WebsiteLogins from "./website-logins";
import { workspaceHref, type Workspace } from "./workspaces";

type Result = { draft: WebsiteDraft } | { error: string; status?: number };

function WebsiteFields({ site }: { site: HandoffFields }) {
  return <dl className="vw-website-fields">
    <div><dt>Domain</dt><dd>{site.domain}</dd></div>
    {site.live_url && <div><dt>Live site</dt><dd><a href={site.live_url}>Open website</a></dd></div>}
    {site.admin_url && <div><dt>Admin dashboard</dt><dd><a href={site.admin_url}>Open admin dashboard</a></dd></div>}
    {site.renewal_date && <div><dt>Domain renewal</dt><dd>{site.renewal_date}</dd></div>}
    {site.support_email && <div><dt>Support</dt><dd><a href={`mailto:${site.support_email}`}>{site.support_email}</a></dd></div>}
  </dl>;
}

export default function WebsiteDetail({ id, workspace }: { id: string; workspace: Workspace }) {
  const [result, setResult] = useState<Result>();
  const [retry, retryLoad] = useState(0);
  const [notice, setNotice] = useState("");
  const [view, setView] = useState<"draft" | "preview" | "published" | "logins">("draft");
  const [publishError, setPublishError] = useState("");
  const [busy, setBusy] = useState(false);
  const publishing = useRef(false);
  const resource = `/vault/websites/${encodeURIComponent(id)}`;

  useEffect(() => {
    const abort = new AbortController();
    api<WebsiteDraft>(resource, { signal: abort.signal, cache: "no-store" }).then(draft => {
      if (!abort.signal.aborted) setResult({ draft });
    }).catch((error: Error & { status?: number }) => {
      if (!abort.signal.aborted) setResult({ status: error.status, error: error.status === 404 ? "This website could not be found in your agency." : "Could not load website details." });
    });
    return () => abort.abort();
  }, [resource, retry]);

  if (!result) return <p role="status">Loading website…</p>;
  if ("error" in result) return <>
    <h1>Website unavailable</h1>
    <p role="alert">{result.error}</p>
    {result.status === 401
      ? <a className="button accent" href={"/auth?next=" + encodeURIComponent("/vault/app" + workspaceHref(workspace, "clients", undefined, id))}>Sign in to Envi</a>
      : result.status === 404
        ? <a className="button secondary" href={workspaceHref(workspace, "clients")}>Back to clients</a>
        : <button className="button secondary" type="button" onClick={() => { setResult(undefined); retryLoad(n => n + 1); }}>Try again</button>}
  </>;

  const { draft } = result;
  const publication = draft.publication;
  const changed = !publication || publication.revision !== draft.revision;
  const snapshot = view === "published" ? publication?.snapshot : draft;

  async function publish() {
    if (publishing.current || !changed) return;
    publishing.current = true;
    setPublishError("");
    setNotice("");
    setBusy(true);
    try {
      const saved = await api<WebsiteDraft>(resource + "/publish", {
        method: "POST", body: JSON.stringify({ revision: draft.revision }),
      });
      setResult({ draft: saved });
      setView("published");
      setNotice("Handoff published.");
    } catch (error) {
      setPublishError(error instanceof Error ? error.message : "Could not publish the handoff.");
    } finally {
      publishing.current = false;
      setBusy(false);
    }
  }

  return <>
    <a className="vw-back" href={workspaceHref(workspace, "clients", draft.client_id)}><ArrowLeft aria-hidden="true" />{draft.client_name}</a>
    <div className="vw-page-head">
      <div><h1>{draft.name}</h1><p className="vw-description">{draft.domain}</p></div>
      {view === "draft" && <ClientEditor kind="draft" site={draft} onSaved={saved => {
        setResult({ draft: saved });
        setNotice("Draft saved.");
        setPublishError("");
      }} />}
    </div>
    <div className="vw-handoff-controls">
      <div role="group" aria-label="Website views">
        <button type="button" className="button ghost" aria-pressed={view === "draft"} onClick={() => setView("draft")}>Draft</button>
        <button type="button" className="button ghost" aria-pressed={view === "preview"} onClick={() => setView("preview")}>Preview draft</button>
        <button type="button" className="button ghost" aria-pressed={view === "published"} onClick={() => setView("published")}>Published</button>
        <button type="button" className="button ghost" aria-pressed={view === "logins"} onClick={() => setView("logins")}>Logins</button>
      </div>
      <span className={`vw-status${publication && !changed ? " is-published" : ""}`}>
        {publication ? changed ? "Unpublished changes" : "Published" : "Unpublished"}
      </span>
    </div>
    <div className="vw-website-notice" role="status">{notice}</div>
    {view === "logins" ? <WebsiteLogins id={draft.id} published={!!publication} /> : view === "draft" ? <section className="vw-panel vw-website-panel" aria-labelledby="vw-draft">
      <h2 id="vw-draft"><Globe2 aria-hidden="true" /> Website draft</h2>
      <WebsiteFields site={draft} />
    </section> : <>
      <section className="vw-panel vw-website-panel" aria-labelledby="vw-handoff">
        <div className="vw-handoff-heading">
          <p>{view === "preview" ? "Client preview · saved draft" : "Published snapshot"}{snapshot && ` · ${snapshot.client_name}`}</p>
          <h2 id="vw-handoff">{snapshot ? "Your website details" : "No handoff published yet"}</h2>
          {snapshot && <strong>{snapshot.name}</strong>}
        </div>
        {snapshot ? <WebsiteFields site={snapshot} /> : <p className="vw-panel-note">Open Preview draft to review and publish the first handoff.</p>}
      </section>
      <div className="vw-publish-actions">
        {view === "preview" ? <>
          <p>{changed
            ? publication ? "Publishing replaces the current snapshot with these details." : "Publish these details to create the first handoff snapshot."
            : "This draft matches the published handoff."}</p>
          <button className="button accent" type="button" disabled={!changed || busy} onClick={() => void publish()}>
            {busy ? "Publishing…" : publication ? "Publish changes" : "Publish handoff"}
          </button>
          {publishError && <p className="form-error" role="alert">{publishError}</p>}
        </> : publication && <p>
          Published on {new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(publication.published_at))}.
        </p>}
      </div>
      {view === "published" && publication && <WebsiteInvites id={draft.id} />}
    </>}
  </>;
}
