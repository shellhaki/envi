"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import RecoveryKey from "@/components/recovery-key";
import { postJson } from "@/lib/password";

const FALLBACK_ERROR = "We couldn't open this link. Check your connection and try again, or ask for a new link on the sign-in page.";

// SetPasswordForm opens the link from the email and shows its temporary password once. The link's token is
// after the #, which browsers never send to a server; opening it spends the link.
export default function SetPasswordForm() {
  const router = useRouter();
  const opened = useRef(false);
  const foundTitleRef = useRef<HTMLHeadingElement>(null);
  const [found, setFound] = useState<{ email: string; password: string } | null>(null);
  const [error, setError] = useState("");
  // The token stays in memory only (the URL is still scrubbed at once) so a
  // transient failure can be retried instead of losing the link for good.
  const [linkToken, setLinkToken] = useState("");
  const [retrying, setRetrying] = useState(false);
  const submittingRef = useRef(false);

  const open = useCallback(async (token: string) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    try {
      if (!/^[0-9a-f]{64}$/.test(token)) throw new Error("This link is incomplete. Open it again from the email, or ask for a new one on the sign-in page.");
      setFound(await postJson<{ email: string; password: string }>("/api/auth/password-setup", { token }));
    } catch (e) {
      const message = (e as Error).message;
      // Keep messages that already say what to do next; otherwise add the next step.
      setError(/try again|sign-in|new link|ask for/i.test(message) ? message : FALLBACK_ERROR);
    } finally {
      submittingRef.current = false;
    }
  }, []);

  async function retry() {
    if (retrying || submittingRef.current) return;
    // Keep the error (and this button) on screen while retrying; open() replaces
    // it on failure, and the found view takes over on success.
    setRetrying(true);
    try { await open(linkToken); } finally { setRetrying(false); }
  }

  useEffect(() => {
    // Once only: opening spends the link, and React runs effects twice in development.
    if (opened.current) return;
    opened.current = true;
    const token = window.location.hash.slice(1).split(".")[0];
    window.history.replaceState(null, "", window.location.pathname);
    setLinkToken(token);
    void open(token);
  }, [open]);

  useEffect(() => {
    // The password swap is silent to assistive tech without this: announce it by focusing its heading.
    if (found) foundTitleRef.current?.focus({ preventScroll: true });
  }, [found]);

  if (found) return <>
    <h1 ref={foundTitleRef} tabIndex={-1} className="set-password-title">Your temporary password</h1>
    <RecoveryKey
      label="Temporary password"
      value={found.password}
      intro={<p>The temporary password for <strong>{found.email}</strong>. It is shown only now. Copy it, then sign in with an emailed code: you&apos;ll prove this password once to choose your own, then set up two-step sign-in.</p>}
      confirmText="I copied it"
      doneLabel="Sign in"
      onDone={() => router.push(`/auth?email=${encodeURIComponent(found.email)}&next=/secure-account`)}
    />
  </>;
  if (error) return <>
    <h1>This link can&apos;t be opened</h1>
    <p className="form-error" role="alert">{error}</p>
    {/^[0-9a-f]{64}$/.test(linkToken) && <button type="button" className="button accent large" disabled={retrying} onClick={() => void retry()}>{retrying ? "Opening your link..." : "Try again"}{retrying && <span className="spinner" aria-hidden="true" />}</button>}
    <Link className="button secondary large" href="/auth">Go to sign-in</Link>
  </>;
  return <>
    <h1>Opening your link</h1>
    <p>Open the link from your email to see your temporary password once. It will not be shown again.</p>
    <p className="form-note set-password-loading"><span className="spinner" aria-hidden="true" /></p>
    <div className="key-grid single set-password-skeleton" aria-hidden="true"><span /></div>
  </>;
}
