"use client";
import Image from "next/image";
import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Send, X } from "@/components/icons";
import { leave } from "@/lib/sheet";

/*
  Writing to everybody.

  This form emails every subscribed person on the instance, so it is built to
  slow the sender down rather than to be quick: the recipient count is shown
  before anything is typed, and sending needs an explicit confirmation that the
  server checks too.
*/

// Matches the server's body limit (server/src/services/announce.ts).
const MAX_BODY_LENGTH = 20_000;

export type Announcement = {
  id: string; subject: string; body: string; sent_by_email: string;
  recipients: number; failures: number; created_at: string;
};

export default function Announce({
  recipients, sent,
}: { recipients: number; sent: Announcement[] }) {
  const router = useRouter();
  // One idempotency key per pending confirmation: minted when the dialog opens
  // and reused only by retries of that same confirmation, so a lost response
  // can never turn into a second mass-mail.
  const [pending, setPending] = useState<{ subject: string; body: string; form: HTMLFormElement; idempotencyKey: string } | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const people = `${recipients.toLocaleString("en")} ${recipients === 1 ? "person" : "people"}`;

  // Submitting only opens the confirmation; the dialog does the sending.
  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setError("");
    setNote("");
    const subject = String(data.get("subject") ?? "").trim();
    const body = String(data.get("body") ?? "").trim();
    if (!subject) { setError("Write a subject first."); return; }
    if (!body) { setError("Write a message first."); return; }
    if (body.length > MAX_BODY_LENGTH) {
      setError(`Message must be at most ${MAX_BODY_LENGTH.toLocaleString("en")} characters.`);
      return;
    }
    setPending({ subject, body, form, idempotencyKey: crypto.randomUUID() });
  }

  async function send() {
    if (!pending) return;
    const response = await fetch("/api/envi/admin/announcements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subject: pending.subject, body: pending.body, confirm: true, idempotency_key: pending.idempotencyKey }),
    }).catch(() => null);
    if (!response) {
      // No answer at all: the announcement may already have been recorded and
      // emailed. Refresh the sent list before offering a retry; the retry
      // reuses this pending confirmation's key, so even if it did land the
      // server returns the original record instead of sending again.
      router.refresh();
      throw new Error("Could not reach the server, so this announcement may already have been sent. Check the sent list below — retrying is safe and will not send it twice.");
    }
    if (!response.ok) {
      throw new Error((await response.json().catch(() => ({})))?.error ?? "Could not send that.");
    }
    pending.form.reset();
    setPending(null);
    setNote(`Sending to ${people}. Delivery runs in the background.`);
    router.refresh();
  }

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Announce</h2>
        <span className="badge">{recipients.toLocaleString("en")} subscribed</span>
      </div>

      <form className="admin-announce-form" onSubmit={review}>
        {/* Every announcement opens with this, so the writer sees what the reader will. */}
        <Image unoptimized className="admin-announce-banner" src="/email/newsletter-banner.png" alt="The banner at the top of every announcement" width={1120} height={320} />
        <label>
          <span>Subject</span>
          <input name="subject" required maxLength={120} placeholder="What changed" />
        </label>
        <label>
          <span>Message</span>
          <textarea name="body" required rows={7} maxLength={MAX_BODY_LENGTH}
                    placeholder={"Write it as a person.\n\nBlank lines become paragraphs."} />
        </label>

        <p className="admin-announce-warn">
          <AlertTriangle />
          This goes to everyone who has not unsubscribed. There is no recall.
        </p>

        {error && <p role="alert" className="form-error">{error}</p>}
        {note && <p className="admin-announce-note">{note}</p>}

        <button className="button primary" disabled={recipients === 0}>
          <Send />{`Send to ${recipients.toLocaleString("en")}`}
        </button>
      </form>

      {pending && (
        <ConfirmSend subject={pending.subject} people={people} close={leave(() => setPending(null))} onConfirm={send} />
      )}

      {sent.length > 0 && (
        <table className="data-table admin-announce-table">
          <thead className="thead"><tr><th scope="col">Subject</th><th scope="col">Sent by</th><th scope="col">Reach</th><th scope="col">When</th></tr></thead>
          <tbody>
            {sent.map((a) => (
              <tr className="trow" key={a.id}>
                <td><strong>{a.subject}</strong></td>
                <td className="admin-dim">{a.sent_by_email || "—"}</td>
                <td>
                  {a.recipients.toLocaleString("en")}
                  {a.failures > 0 && <small className="admin-fail"> {a.failures} failed</small>}
                </td>
                <td className="admin-dim">{new Date(a.created_at).toLocaleDateString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function ConfirmSend({ subject, people, close, onConfirm }: {
  subject: string; people: string; close: () => void; onConfirm: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Captured before autoFocus moves focus into the dialog, so closing can
  // hand focus back to whatever opened it (the Send button).
  const [returnFocusTo] = useState<HTMLElement | null>(() =>
    typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null,
  );
  useEffect(() => () => returnFocusTo?.focus?.(), [returnFocusTo]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, close]);

  return (
    <div className="dialog-backdrop" onMouseDown={busy ? undefined : close}>
      <form className="dialog" role="dialog" aria-modal="true" aria-labelledby="confirm-send-title" onMouseDown={(e) => e.stopPropagation()} onKeyDown={(e) => {
        if (e.key !== "Tab") return;
        const focusable = Array.from(
          e.currentTarget.querySelectorAll('button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'),
        ) as HTMLElement[];
        if (focusable.length === 0) { e.preventDefault(); return; }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        if (!focusable.includes(active as HTMLElement)) { e.preventDefault(); first.focus(); return; }
        if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
      }} onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try { await onConfirm(); } catch (x) { setBusy(false); setError((x as Error).message); }
      }}>
        <header><h2 id="confirm-send-title">Send to {people}?</h2><button type="button" className="icon-btn" aria-label="Close confirmation" onClick={close} disabled={busy}><X /></button></header>
        <p className="dialog-sub">
          &ldquo;{subject}&rdquo; goes to everyone who has not unsubscribed. Once it starts, it cannot be called back.
        </p>
        {error && <p role="alert" className="form-error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="button secondary" autoFocus onClick={close} disabled={busy}>Keep editing</button>
          <button className="button primary" disabled={busy}>
            {busy && <span className="spinner" />}{busy ? "Sending…" : "Send it"}
          </button>
        </div>
      </form>
    </div>
  );
}
