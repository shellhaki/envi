"use client";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy, Download } from "@/components/icons";

// RecoveryKey shows a recovery key once: grouped for reading, with copy, download and a box to tick
// before going on. intro replaces the explanation (the set-password page shows a temporary password this way).
// The secret itself is ordinary perceivable text only: it is never put in an aria-label or any other
// attribute, so it cannot leak through the accessibility-tree attribute surface. label names the
// group generically ("Recovery key", or "Temporary password" on the set-password page).
export default function RecoveryKey({ value, onDone, doneLabel = "Continue", intro, confirmText = "I saved my recovery key somewhere safe", fileName = "envi-recovery-key.txt", label = "Recovery key" }: {
  value: string; onDone: () => void; doneLabel?: string; intro?: ReactNode; confirmText?: string; fileName?: string; label?: string;
}) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const copyTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => { if (copyTimer.current !== undefined) window.clearTimeout(copyTimer.current); }, []);
  const groups = value.includes("-") ? value.split("-") : [value];

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopyError(false);
      setCopied(true);
      if (copyTimer.current !== undefined) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
      setCopyError(true);
    }
  }

  function download() {
    const text = "Envi recovery key\n\n" + value + "\n\nKeep this somewhere safe. It resets your password and gets you past a lost phone.\n";
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: fileName });
    // Append before clicking and defer revoking: revoking synchronously right
    // after a.click() on an unattached anchor cancels the download in some
    // browsers, silently losing the only copy of the key.
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <div className="recovery-key">
    {intro ?? <p>It resets your password if you forget it, and gets you in if you lose your phone. Envi can&apos;t show it again or reset it for you.</p>}
    <div className={"key-grid" + (groups.length === 1 ? " single" : "")} role="group" aria-label={label}>
      {groups.map((g, i) => <Fragment key={i}><code>{g}</code>{i < groups.length - 1 && <span className="sr-only">-</span>}</Fragment>)}
    </div>
    <div className="key-actions">
      <button type="button" className="button secondary" onClick={() => void copy()}>{copied ? <Check /> : <Copy />}{copied ? "Copied" : "Copy"}</button>
      {groups.length > 1 && <button type="button" className="button secondary" onClick={download}><Download />Download</button>}
    </div>
    {copyError && <p role="status">Copy failed — triple-click the key above and press Cmd/Ctrl+C.</p>}
    <label className="check"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> {confirmText}</label>
    <button type="button" className="button accent large" disabled={!saved} onClick={onDone}>{doneLabel}</button>
  </div>;
}
