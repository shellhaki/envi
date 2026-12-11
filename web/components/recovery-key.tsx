"use client";
import { useState, type ReactNode } from "react";
import { Check, Copy, Download } from "lucide-react";

// RecoveryKey shows a recovery key once: grouped for reading, with copy, download and a box to tick
// before going on. intro replaces the explanation (the set-password page shows a temporary password this way).
export default function RecoveryKey({ value, onDone, doneLabel = "Continue", intro, confirmText = "I saved my recovery key somewhere safe", fileName = "envi-recovery-key.txt" }: {
  value: string; onDone: () => void; doneLabel?: string; intro?: ReactNode; confirmText?: string; fileName?: string;
}) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const groups = value.includes("-") ? value.split("-") : [value];

  function download() {
    const text = `Envi recovery key\n\n${value}\n\nKeep this somewhere safe. It resets your password and gets you past a lost phone.\n`;
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: fileName });
    a.click();
    URL.revokeObjectURL(url);
  }

  return <div className="recovery-key">
    {intro ?? <p>It resets your password if you forget it, and gets you in if you lose your phone. Envi can&apos;t show it again or reset it for you.</p>}
    <div className={`key-grid${groups.length === 1 ? " single" : ""}`} aria-label="Recovery key">
      {groups.map((g, i) => <code key={i}>{g}</code>)}
    </div>
    <div className="key-actions">
      <button type="button" className="button secondary" onClick={() => { void navigator.clipboard.writeText(value); setCopied(true); }}>{copied ? <Check /> : <Copy />}{copied ? "Copied" : "Copy"}</button>
      {groups.length > 1 && <button type="button" className="button secondary" onClick={download}><Download />Download</button>}
    </div>
    <label className="check"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> {confirmText}</label>
    <button type="button" className="button primary large" disabled={!saved} onClick={onDone}>{doneLabel}</button>
  </div>;
}
