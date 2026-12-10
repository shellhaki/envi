"use client";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import RecoveryKey from "@/components/recovery-key";
import { api } from "@/lib/api";
import { derivePasswordKeys, fromBase64Url, MIN_PASSWORD_LENGTH, newPassword, postJson, toBase64Url, type Kdf } from "@/lib/password";

// Setting or changing an Envi Cloud password. Both are turned into keys here; only the keys are sent. A
// first password makes this person's key pair and shows their recovery key once.
export default function AccountPassword({ email, isSet }: { email: string; isSet: boolean }) {
  const router = useRouter();
  const [current, setCurrent] = useState(""); const [next, setNext] = useState(""); const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [done, setDone] = useState(false);
  const [recoveryKey, setRecoveryKey] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault(); setError(""); setDone(false);
    if (next.length < MIN_PASSWORD_LENGTH) { setError(`Use at least ${MIN_PASSWORD_LENGTH} characters.`); return; }
    if (next !== repeat) { setError("The new passwords don't match."); return; }
    setBusy(true);
    try {
      let currentAuthKey = "", currentKek = "";
      if (isSet) {
        const old = await postJson<{ salt: string; kdf: Kdf }>("/api/auth/prelogin", { email });
        const keys = await derivePasswordKeys(current, fromBase64Url(old.salt), old.kdf);
        currentAuthKey = toBase64Url(keys.authKey); currentKek = toBase64Url(keys.kek);
      }
      const reply = await api<{ recovery_key?: string }>("/me/password", { method: "POST", body: JSON.stringify({
        ...(await newPassword(next)), current_auth_key: currentAuthKey, current_kek: currentKek,
      }) });
      setCurrent(""); setNext(""); setRepeat("");
      if (reply.recovery_key) setRecoveryKey(reply.recovery_key);
      else setDone(true);
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }
  if (recoveryKey) return <RecoveryKey value={recoveryKey} onDone={() => { setRecoveryKey(""); router.refresh(); }} doneLabel="Done" />;
  return <form className="password-form" onSubmit={submit}>
    {isSet && <label>Current password<input required type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} /></label>}
    <label>New password<input required minLength={MIN_PASSWORD_LENGTH} type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></label>
    <label>Repeat new password<input required minLength={MIN_PASSWORD_LENGTH} type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} /></label>
    {error && <p className="form-error">{error}</p>}
    {done && <p className="form-success">Password changed. Your recovery key still works.</p>}
    <button className="button primary" disabled={busy}>{busy ? "Saving..." : isSet ? "Change password" : "Set password"}</button>
  </form>;
}
