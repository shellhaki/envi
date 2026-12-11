"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import RecoveryKey from "@/components/recovery-key";
import { postJson } from "@/lib/password";

// SetPasswordForm opens the link from the email and shows its temporary password once. The link's token is
// after the #, which browsers never send to a server; opening it spends the link.
export default function SetPasswordForm() {
  const router = useRouter();
  const opened = useRef(false);
  const [found, setFound] = useState<{ email: string; password: string } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    // Once only: opening spends the link, and React runs effects twice in development.
    if (opened.current) return;
    opened.current = true;
    const token = window.location.hash.slice(1).split(".")[0];
    window.history.replaceState(null, "", window.location.pathname);
    void (async () => {
      try {
        if (!/^[0-9a-f]{64}$/.test(token)) throw new Error("This link is incomplete. Open it again from the email, or ask for a new one on the sign-in page.");
        setFound(await postJson<{ email: string; password: string }>("/api/auth/password-setup", { token }));
      } catch (e) { setError((e as Error).message); }
    })();
  }, []);

  if (found) return <RecoveryKey
    value={found.password}
    intro={<p>The temporary password for <strong>{found.email}</strong>. It is shown only now. Copy it, then sign in with it: you&apos;ll choose your own password and set up two-step sign-in next.</p>}
    confirmText="I copied it"
    doneLabel="Sign in"
    onDone={() => router.push(`/auth?email=${encodeURIComponent(found.email)}&next=/secure-account`)}
  />;
  return <>{error ? <p className="form-error">{error}</p> : <p>Opening your link...</p>}<Link className="text-link" href="/auth">Go to sign-in</Link></>;
}
