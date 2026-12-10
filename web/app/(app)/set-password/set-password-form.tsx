"use client";
import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import RecoveryKey from "@/components/recovery-key";
import { derivePasswordKeys, fromBase64Url, MIN_PASSWORD_LENGTH, newPassword, postJson, toBase64Url, type Kdf } from "@/lib/password";

type Link = { token: string; defaultPassword: string };
type Info = { email: string; fresh: boolean; salt: string; kdf: Kdf };

// SetPasswordForm turns the link's default password into the one the person chooses. The default
// password unlocks their key pair here in the browser; only derived keys go to the server.
export default function SetPasswordForm() {
  const [link, setLink] = useState<Link | null>(null);
  const [info, setInfo] = useState<Info | null>(null);
  const [password, setPassword] = useState(""); const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(""); const [error, setError] = useState("");
  const [recoveryKey, setRecoveryKey] = useState("");
  const [finished, setFinished] = useState(false);

  useEffect(() => {
    const [token = "", defaultPassword = ""] = window.location.hash.slice(1).split(".");
    // The link's secret part leaves the address bar (and the history) at once.
    window.history.replaceState(null, "", window.location.pathname);
    void (async () => {
      try {
        if (!/^[0-9a-f]{64}$/.test(token)) throw new Error("This link is incomplete. Open it again from the email, or ask for a new one on the sign-in page.");
        const found = await postJson<Info>("/api/auth/password-setup/start", { token });
        setLink({ token, defaultPassword });
        setInfo(found);
      } catch (e) { setError((e as Error).message); }
    })();
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault(); setError("");
    if (password.length < MIN_PASSWORD_LENGTH) { setError(`Use at least ${MIN_PASSWORD_LENGTH} characters.`); return; }
    if (password !== repeat) { setError("The passwords don't match."); return; }
    if (!link || !info) return;
    try {
      setBusy("Unlocking your key...");
      const current = !info.fresh && link.defaultPassword
        ? toBase64Url((await derivePasswordKeys(link.defaultPassword, fromBase64Url(info.salt), info.kdf)).kek) : "";
      setBusy("Protecting it with your password...");
      const fields = await newPassword(password);
      const reply = await postJson<{ recovery_key: string }>("/api/auth/password-setup", { token: link.token, current_kek: current, ...fields });
      setPassword(""); setRepeat(""); setRecoveryKey(reply.recovery_key);
    } catch (e) { setError((e as Error).message); }
    setBusy("");
  }

  if (finished) return <>
    <p>Your password is set. Sign in with it now; you&apos;ll then set up two-step sign-in with an authenticator app.</p>
    <Link className="button accent large" href="/auth?next=/settings%23two-step">Sign in</Link>
  </>;
  if (recoveryKey) return <RecoveryKey value={recoveryKey} onDone={() => setFinished(true)} doneLabel="Continue to sign in" />;
  if (!info) return <>{error ? <p className="form-error">{error}</p> : <p>Checking your link...</p>}<Link className="text-link" href="/auth">Go to sign-in</Link></>;
  return <form className="auth-form" onSubmit={submit}>
    <p>For <strong>{info.email}</strong>. Your password unlocks the keys that protect your secrets: Envi never sees it and can&apos;t reset it without your recovery key.</p>
    {info.fresh && <p className="form-note">This link makes you a new key. Teammates share each project&apos;s key with you again the next time they open it; secrets only you could open are lost.</p>}
    <label>New password<input autoFocus required minLength={MIN_PASSWORD_LENGTH} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
    <label>Repeat it<input required minLength={MIN_PASSWORD_LENGTH} type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} /></label>
    {error && <p className="form-error">{error}</p>}
    <button className="button accent large" disabled={Boolean(busy)}>{busy || "Set password"}{busy && <span className="spinner" />}</button>
  </form>;
}
