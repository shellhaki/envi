"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Mail, Smartphone, X } from "lucide-react";
import CodeInput from "@/components/security/code-input";

export function Verification({ title, email, busy, cancel, children, authenticator }: {
  title: string; email: string; busy: boolean; cancel: () => void; children: ReactNode; authenticator?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    node.querySelector("input")?.focus();
    return () => node.close();
  }, []);
  const Icon = authenticator ? Smartphone : Mail;
  return <dialog className="verification" ref={dialog} aria-labelledby="verify-title"
    onCancel={e => { e.preventDefault(); if (!busy) cancel(); }}>
    <button className="verify-close" type="button" disabled={busy} aria-label="Cancel verification" onClick={cancel}><X size={18}/></button>
    <Icon size={23} aria-hidden/>
    <h2 id="verify-title">{title}</h2>
    <p>{authenticator ? "Use your authenticator app for " : "Enter the six-digit code sent to "}<strong>{email}</strong>.</p>
    {children}
  </dialog>;
}

export function Challenge({ value, change, busy, error, authenticator }: {
  value: string; change: (value: string) => void; busy: boolean; error: string; authenticator?: boolean;
}) {
  const [recovery, setRecovery] = useState(false);
  return <>
    {recovery ? <label>Recovery key<input required autoFocus autoComplete="off" value={value} disabled={busy}
      onChange={e => change(e.target.value)} aria-invalid={!!error} aria-describedby={error ? "auth-error" : undefined}/></label>
      : <CodeInput value={value} onChange={change} invalid={!!error} errorId={error ? "auth-error" : undefined} disabled={busy}/>}
    {authenticator && <button type="button" className="link-button" disabled={busy}
      onClick={() => { change(""); setRecovery(!recovery); }}>{recovery ? "Use authenticator code" : "Use a recovery key"}</button>}
  </>;
}
