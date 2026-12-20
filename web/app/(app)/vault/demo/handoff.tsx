"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, ArrowUpRight, CalendarDays, Check, Copy, Eye, EyeOff, Globe2, KeyRound, LayoutDashboard, Mail, ShieldCheck } from "@/components/icons";

const invitedEmail = "owner@palmandflour.example";
const samplePassword = "PalmFlour-Sample-2026!";

export default function Handoff() {
  const [verified, setVerified] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [copyStatus, setCopyStatus] = useState("");
  const details = useRef<HTMLHeadingElement>(null);
  const password = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (verified) details.current?.focus();
  }, [verified]);

  function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = new FormData(event.currentTarget).get("email");
    if (typeof email !== "string" || email.trim().toLowerCase() !== invitedEmail) {
      setInvalid(true);
      return;
    }
    setVerified(true);
  }

  async function copyPassword() {
    try {
      await navigator.clipboard.writeText(samplePassword);
      setCopyStatus("Sample password copied.");
    } catch {
      setRevealed(true);
      setCopyStatus("Clipboard unavailable. Select the sample password to copy it manually.");
    }
  }

  return <>
    <div className="handoff-heading">
      <div className="handoff-monogram" aria-hidden="true">PF</div>
      <div className="handoff-byline">Palm &amp; Flour <span>·</span> Handoff by Fieldwork Studio</div>
      <h1 ref={details} tabIndex={-1}>Your website details</h1>
    </div>
    {verified ? <>
      <section className="handoff-card" aria-labelledby="site-heading">
        <h2 id="site-heading">Website</h2>
        <ul className="handoff-links">
          <li><Globe2 aria-hidden="true" /><div><span>Live site</span><a href="https://palmandflour.example/">palmandflour.example <ArrowUpRight aria-hidden="true" /></a></div></li>
          <li><CalendarDays aria-hidden="true" /><div><span>Domain renewal</span><strong>18 September 2027</strong><small>palmandflour.example</small></div></li>
          <li><LayoutDashboard aria-hidden="true" /><div><span>Admin dashboard</span><a href="https://palmandflour.example/wp-admin/">WordPress dashboard <ArrowUpRight aria-hidden="true" /></a></div></li>
          <li><Mail aria-hidden="true" /><div><span>Agency support</span><a href="mailto:support@fieldwork.example">support@fieldwork.example</a></div></li>
        </ul>
      </section>
      <section className="handoff-card" aria-labelledby="logins-heading">
        <div className="handoff-card-head"><h2 id="logins-heading">Shared logins</h2><span className="handoff-badge">Sample data</span></div>
        <div className="handoff-login"><KeyRound aria-hidden="true" /><div><strong>WordPress admin</strong><span>{invitedEmail}</span></div></div>
        <label className="handoff-password-label" htmlFor="sample-password">Password</label>
        <input id="sample-password" className="handoff-input handoff-password" ref={password} type={revealed ? "text" : "password"} value={samplePassword} readOnly autoComplete="off" onFocus={() => { if (revealed) password.current?.select(); }} />
        <div className="handoff-actions">
          <button type="button" className="button secondary" aria-controls="sample-password" onClick={() => setRevealed(value => !value)}>
            {revealed ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
            {revealed ? "Hide" : "Reveal"}
          </button>
          <button type="button" className="button secondary" onClick={() => void copyPassword()}>
            {copyStatus === "Sample password copied." ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}Copy
          </button>
        </div>
        <div role="status" className="handoff-copy-status">{copyStatus}</div>
      </section>
      <p className="handoff-note">Keep this link to find your handoff again. The website, addresses and login shown here are fictional.</p>
    </> : <section className="handoff-card" aria-labelledby="verify-heading">
      <div className="handoff-card-head"><h2 id="verify-heading">Demo verification</h2><ShieldCheck aria-hidden="true" /></div>
      <p className="handoff-explain">Confirm the sample email address to open the handoff. This preview sends no email.</p>
      <form onSubmit={verify}>
        <label htmlFor="handoff-email">Invited email</label>
        <input className="handoff-input" id="handoff-email" name="email" type="email" autoComplete="off" autoCapitalize="none"
          spellCheck={false} required defaultValue={invitedEmail} aria-invalid={invalid}
          aria-describedby={invalid ? "handoff-email-error" : undefined} onChange={() => setInvalid(false)} />
        {invalid && <p id="handoff-email-error" className="handoff-error" role="alert">Use the sample address {invitedEmail}.</p>}
        <button className="button accent handoff-open" type="submit">Open website details <ArrowRight aria-hidden="true" /></button>
      </form>
    </section>}
  </>;
}
