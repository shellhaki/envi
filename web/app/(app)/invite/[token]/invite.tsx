"use client";
import { FormEvent, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowRight, ShieldCheck } from "lucide-react";
import Brand from "@/components/brand";

type Preview = { Email: string; ProjectName: string; EnvironmentName: string; Permission: string; ExpiresAt: string };
// "checking" covers both the initial preview load and the accept attempt that
// follows it — a visitor who is already signed in as the invited address
// never sees an intermediate state, they just land on "accepted".
type Phase = "checking" | "invalid" | "needs-code" | "mismatch" | "accepted" | "error";

const NETWORK_ERROR = "Couldn’t reach Envi. Check your connection and try again.";
// Invite tokens are opaque URL-safe strings (the server issues 64 hex chars);
// anything with /, ?, . or % in it can never be one, so reject it before fetching.
const INVITE_TOKEN = /^[A-Za-z0-9_-]{4,128}$/;

async function api(path: string, init: RequestInit = {}) {
  try {
    const r = await fetch(path, { ...init, headers: { "Content-Type": "application/json", ...init.headers } });
    const body = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, body };
  } catch {
    return { ok: false, status: 0, body: {} };
  }
}

// enviAuth: people sign in at Envi Auth and come back here, instead of typing an emailed code on this page.
export default function Invite({ enviAuth }: { enviAuth: boolean }) {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("checking");
  const [preview, setPreview] = useState<Preview>();
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submittingRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!token || !INVITE_TOKEN.test(token)) { setPhase("invalid"); return; }
      try {
        const p = await api(`/api/envi/invitations/${encodeURIComponent(token)}`);
        if (cancelled) return;
        if (p.status === 0) { setPhase("error"); return; }
        if (!p.ok) { setPhase("invalid"); return; }
        setPreview(p.body);
        // Signed in already? This resolves instantly for the common case — the
        // same browser that requested the invite, or someone who was already
        // logged in as the invited address.
        const accept = await api("/api/envi/invitations/accept", { method: "POST", body: JSON.stringify({ token }) });
        if (cancelled) return;
        if (accept.ok) { setPhase("accepted"); return; }
        if (accept.status === 401) { setPhase("needs-code"); return; }
        if (accept.status === 403) { setPhase("mismatch"); return; }
        if (accept.status === 404 || accept.status === 410) { setPhase("invalid"); return; }
        setPhase("error");
      } catch {
        if (!cancelled) setPhase("error");
      }
    })();
    return () => { cancelled = true; };
  }, [token]);

  async function requestCode() {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setBusy(true); setError("");
    try {
      const r = await api("/api/auth/request", { method: "POST", body: JSON.stringify({ email: preview?.Email }) });
      if (!r.ok) { setError(r.status === 0 ? NETWORK_ERROR : "Could not send a code. Try again."); return; }
      setSent(true);
    } catch {
      setError(NETWORK_ERROR);
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  }
  async function verifyAndAccept(event: FormEvent) {
    event.preventDefault();
    if (submittingRef.current) return;
    submittingRef.current = true;
    setBusy(true); setError("");
    try {
      const v = await api("/api/auth/verify", { method: "POST", body: JSON.stringify({ email: preview?.Email, code }) });
      if (!v.ok) { setError(v.status === 0 ? NETWORK_ERROR : "That code didn't work. Check it and try again."); return; }
      const accept = await api("/api/envi/invitations/accept", { method: "POST", body: JSON.stringify({ token }) });
      if (accept.ok) { setPhase("accepted"); return; }
      if (accept.status === 0) { setError(NETWORK_ERROR); return; }
      if (accept.status === 403) { setPhase("mismatch"); return; }
      if (accept.status === 401) { setSent(false); setCode(""); setError("Your session expired — send a new code."); return; }
      if (accept.status === 404 || accept.status === 410) { setPhase("invalid"); return; }
      setPhase("error");
    } catch {
      setError(NETWORK_ERROR);
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  }
  async function switchAccount() {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setBusy(true); setError("");
    try {
      const r = await api("/api/auth/logout", { method: "POST" });
      if (!r.ok) { setError(r.status === 0 ? NETWORK_ERROR : "Couldn’t sign out. Try again."); return; }
      setPhase("needs-code");
    } catch {
      setError(NETWORK_ERROR);
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  }

  return <main className="auth-page">
    <header><Brand /></header>
    <section className="auth-box" aria-busy={phase === "checking"}>
      {phase === "checking" && <><span className="kicker">Invitation</span><h1 className="invite-checking-title"><span className="spinner" aria-hidden />Checking your invite&hellip;</h1><span className="skeleton invite-skeleton invite-skeleton-pill" aria-hidden /><span className="skeleton invite-skeleton invite-skeleton-line" aria-hidden /><span className="skeleton invite-skeleton invite-skeleton-short" aria-hidden /><p className="sr-only" role="status" aria-live="polite">Checking your invite&hellip;</p></>}

      {phase === "invalid" && <><span className="kicker">Invitation</span><h1>This invite isn&rsquo;t valid</h1><p>It may have already been accepted, revoked, or it&rsquo;s expired. Ask whoever invited you to send a new one.</p><a className="button secondary large" href="/auth">Go to sign in</a></>}

      {phase === "error" && <><span className="kicker">Invitation</span><h1>Couldn&rsquo;t accept this invitation</h1><p>We couldn&rsquo;t accept this invitation just now. Try opening the link again.</p><button className="button accent large" onClick={() => window.location.reload()}>Try again</button><a className="button secondary large" href="/dashboard">Go to dashboard</a></>}

      {phase === "accepted" && preview && <>
        <span className="done-mark"><ShieldCheck /></span>
        <span className="kicker">Invitation accepted</span>
        <h1>You&rsquo;re in on {preview.ProjectName}</h1>
        <p>You have {preview.Permission} access{preview.EnvironmentName ? ` to ${preview.EnvironmentName}` : ""}.</p>
        <button className="button accent large" onClick={() => router.push("/dashboard")}>Go to dashboard<ArrowRight /></button>
      </>}

      {phase === "mismatch" && preview && <>
        <span className="kicker">Wrong account</span>
        <h1>This invite is for {preview.Email}</h1>
        <p>You&rsquo;re signed in with a different account. Sign out and continue with {preview.Email} to accept it.</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="button accent large" disabled={busy} onClick={switchAccount}>{busy && <span className="spinner" aria-hidden />}Sign out and continue</button>
      </>}

      {phase === "needs-code" && preview && <>
        <span className="kicker">You&rsquo;ve been invited</span>
        <h1>Join {preview.ProjectName} on Envi</h1>
        <p className="invite-summary"><ShieldCheck /> {preview.Permission} access{preview.EnvironmentName ? ` · ${preview.EnvironmentName}` : ""}</p>
        {enviAuth
          ? <p>Sign in or create an account with <strong>{preview.Email}</strong>.</p>
          : <p>We&rsquo;ll send a one-time code to <strong>{preview.Email}</strong>{sent ? "" : " to confirm it&rsquo;s you"}. If you don&rsquo;t have an Envi account yet, this creates one.</p>}
        {preview.ExpiresAt && <small className="invite-expiry">Invite expires {new Date(preview.ExpiresAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}.</small>}
        {enviAuth
          ? <a className="button accent large" href={`/api/auth/envi/start?next=${encodeURIComponent(`/invite/${token}`)}`}>Continue<ArrowRight /></a>
          : !sent
          ? <button className="button accent large" disabled={busy} onClick={requestCode}>{busy && <span className="spinner" aria-hidden />}Send code{!busy && <ArrowRight />}</button>
          : <form className="auth-form" onSubmit={verifyAndAccept}>
              <label>One-time code<input id="invite-code" aria-invalid={Boolean(error)} aria-describedby={error ? "invite-code-error" : undefined} autoFocus required inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" /></label>
              {error && <p className="form-error" role="alert" id="invite-code-error">{error}</p>}
              <button className="button accent large" disabled={busy}>{busy && <span className="spinner" aria-hidden />}Verify and join{!busy && <ArrowRight />}</button>
              <button type="button" className="button ghost" disabled={busy} onClick={() => { setCode(""); void requestCode(); }}>Resend code</button>
            </form>}
        {!sent && error && <p className="form-error" role="alert">{error}</p>}
      </>}
    </section>
  </main>;
}
