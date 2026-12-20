"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, Copy, Eye, EyeOff, FileText, KeyRound, LockKeyhole, Trash2 } from "@/components/icons";
import { api } from "@/lib/api";
import { personalItemsUrl, type PersonalDetail, type PersonalSummary } from "./personal-data";

export default function PersonalItem({ item, onBack, onRemove, itemsUrl = personalItemsUrl, sharedName }: {
  item: PersonalSummary; onBack: () => void; onRemove?: (id: string) => void; itemsUrl?: string; sharedName?: string;
}) {
  const [detail, setDetail] = useState<PersonalDetail>();
  const [password, setPassword] = useState("");
  const [loadError, setLoadError] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const request = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const path = `${itemsUrl}/${encodeURIComponent(item.id)}`;

  useEffect(() => {
    const controller = new AbortController();
    api<PersonalDetail>(path, { signal: controller.signal, cache: "no-store" }).then(data => {
      if (!controller.signal.aborted) setDetail(data);
    }).catch(() => { if (!controller.signal.aborted) setLoadError(true); });
    const hide = () => { if (document.hidden) setPassword(""); };
    document.addEventListener("visibilitychange", hide);
    return () => {
      controller.abort();
      request.current?.abort();
      document.removeEventListener("visibilitychange", hide);
    };
  }, [path]);

  useEffect(() => { heading.current?.focus(); }, []);

  async function access(action: "reveal" | "copy") {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    setStatus("");
    const result = api<{ password: string }>(path + "/reveal", { method: "POST", signal: controller.signal });
    let clipboard: Promise<boolean> | null = null;
    // Start the clipboard write in the user gesture on browsers that support a deferred item.
    if (action === "copy" && navigator.clipboard && typeof ClipboardItem !== "undefined") {
      try {
        clipboard = navigator.clipboard.write([new ClipboardItem({
          "text/plain": result.then(value => {
            if (controller.signal.aborted) throw new Error("Item closed.");
            return new Blob([value.password], { type: "text/plain" });
          }),
        })]).then(() => true, () => false);
      } catch {
        // Try the standard clipboard API after fetching the sample value.
      }
    }
    try {
      const value = await result;
      if (controller.signal.aborted) return;
      if (action === "reveal") {
        if (!document.hidden) setPassword(value.password);
      } else {
        if (!await clipboard && !controller.signal.aborted) await navigator.clipboard.writeText(value.password);
        if (!controller.signal.aborted) setStatus("Sample password copied.");
      }
    } catch {
      if (!controller.signal.aborted) setError(action === "copy"
        ? "Could not copy the sample password. Reveal it to copy manually."
        : "Could not reveal the sample password.");
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  async function remove() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      await api(path, { method: "DELETE", signal: controller.signal });
      if (!controller.signal.aborted) onRemove?.(item.id);
    } catch {
      if (!controller.signal.aborted) setError("Could not remove the sample.");
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const Icon = item.kind === "login" ? KeyRound : FileText;
  return <section className="vp-detail" aria-labelledby="vp-item-title">
    <button type="button" className="button ghost vp-back" onClick={onBack}><ArrowLeft aria-hidden="true" />Back to items</button>
    <header className="vp-item-head">
      <span className="vp-type-icon"><Icon aria-hidden="true" /></span>
      <div><h2 id="vp-item-title" ref={heading} tabIndex={-1}>{item.title}</h2><p><LockKeyhole aria-hidden="true" />{sharedName ? `Shared in ${sharedName}` : "Only you"} · Sample {item.kind}</p></div>
    </header>
    {loadError ? <p role="alert">Could not open this sample. Go back to the list and try again.</p> : detail ? <>
      {detail.kind === "login" && <dl className="vp-fields">
        <div><dt>Website</dt><dd><a href={detail.website}>{detail.subtitle} <ArrowUpRight aria-hidden="true" /></a></dd></div>
        <div><dt>Username</dt><dd>{detail.username}</dd></div>
        <div>
          <dt>Sample password</dt>
          <dd className="vp-password">
            <code aria-label={password ? undefined : "Password hidden"}>{password || "••••••••••••"}</code>
            <div>
              <button type="button" className="button secondary" disabled={busy}
                onClick={() => password ? setPassword("") : void access("reveal")}>
                {password ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}{password ? "Hide" : "Reveal"}
              </button>
              <button type="button" className="button secondary" disabled={busy} onClick={() => void access("copy")}><Copy aria-hidden="true" />Copy</button>
            </div>
          </dd>
        </div>
      </dl>}
      <section className="vp-note" aria-label={detail.kind === "login" ? "Notes" : "Sample note"}>
        {detail.kind === "login" && <h3>Notes</h3>}
        <p>{detail.note}</p>
      </section>
      {onRemove && <footer className="vp-item-actions">
        {confirmRemove ? <>
          <span>{sharedName ? "Remove this shared copy?" : "Remove this sample from My Vault?"}</span>
          <button type="button" className="button secondary" onClick={() => setConfirmRemove(false)} disabled={busy}>Cancel</button>
          <button type="button" className="button secondary" onClick={() => void remove()} disabled={busy}>Remove sample</button>
        </> : <button type="button" className="button ghost" onClick={() => setConfirmRemove(true)} disabled={busy}><Trash2 aria-hidden="true" />Remove</button>}
      </footer>}
    </> : <p role="status">Opening sample…</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="vp-feedback" role="status">{status}</div>
  </section>;
}
