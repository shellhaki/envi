"use client";
import { useState, type ReactNode } from "react";

// RecoveryKey shows a recovery key once, with a way to copy it and a box to tick before going on.
// intro replaces the recovery-key explanation (the two-step recovery codes use this too).
export default function RecoveryKey({ value, onDone, doneLabel = "Continue", intro, confirmText = "I saved my recovery key somewhere safe" }: {
  value: string; onDone: () => void; doneLabel?: string; intro?: ReactNode; confirmText?: string;
}) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  return <div className="recovery-key">
    {intro ?? <p><strong>Your recovery key.</strong> It is the only way back to your secrets if you forget your password. Envi can&apos;t show it again or reset it for you. Print it or keep it in a password manager.</p>}
    <code>{value}</code>
    <button type="button" className="button secondary" onClick={() => { void navigator.clipboard.writeText(value); setCopied(true); }}>{copied ? "Copied" : "Copy"}</button>
    <label className="check"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> {confirmText}</label>
    <button type="button" className="button accent large" disabled={!saved} onClick={onDone}>{doneLabel}</button>
  </div>;
}
