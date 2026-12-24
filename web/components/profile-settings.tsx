"use client";
import { FormEvent, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Avatar from "@/components/avatar";
import Sheet from "@/components/sheet";
import { api } from "@/lib/api";
import { readPicture } from "@/lib/picture";

// ProfileSettings: the picture and username every Envi product shows. Envi Auth keeps both.
export default function ProfileSettings({ username, picture, initials }: { username: string | null; picture: string | null; initials: string }) {
  const router = useRouter();
  const file = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");

  async function change(work: () => Promise<unknown>) {
    setBusy(true); setError("");
    try { await work(); router.refresh(); }
    catch (e) { setError((e as Error).message); }
    setBusy(false);
  }
  const upload = (chosen?: File) => chosen && change(async () => api("/me/picture", { method: "PUT", body: JSON.stringify({ picture: await readPicture(chosen) }) }));

  return <>
    <div className="settings-row">
      <span className="settings-picture"><Avatar large picture={picture} initials={initials} />
        <span className="settings-row-text"><strong>Picture</strong>{error && <small className="form-error" role="alert">{error}</small>}</span>
      </span>
      <span className="settings-row-action">
        <input ref={file} type="file" hidden accept="image/png,image/jpeg,image/webp" aria-label="Choose a picture"
          onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
        {picture && <button type="button" className="button ghost" disabled={busy} onClick={() => void change(() => api("/me/picture", { method: "DELETE" }))}>Remove</button>}
        <button type="button" className="button secondary" disabled={busy} onClick={() => file.current?.click()}>{busy ? "Saving..." : picture ? "Change" : "Add picture"}</button>
      </span>
    </div>
    <div className="settings-row">
      <span className="settings-row-text"><strong>Username</strong><small>{username ?? "Not available right now."}</small></span>
      <span className="settings-row-action"><button type="button" className="button secondary" disabled={!username} onClick={() => setEditing(true)}>Change</button></span>
    </div>
    {editing && <Sheet title="Change username" sub="You can change it once every 30 days." onClose={() => setEditing(false)}>
      <UsernameForm current={username ?? ""} onDone={() => { setEditing(false); router.refresh(); }} />
    </Sheet>}
  </>;
}

function UsernameForm({ current, onDone }: { current: string; onDone: () => void }) {
  const [username, setUsername] = useState(current);
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError("");
    try { await api("/me/username", { method: "PUT", body: JSON.stringify({ username: username.trim() }) }); onDone(); }
    catch (e) { setError((e as Error).message); setBusy(false); }
  }
  return <form className="sheet-form" onSubmit={submit}>
    <label>Username<input autoFocus required minLength={3} maxLength={30} autoComplete="off" autoCapitalize="none" spellCheck={false}
      aria-invalid={Boolean(error)} aria-describedby={error ? "username-error" : undefined} value={username} onChange={(e) => setUsername(e.target.value)} /></label>
    {error && <p className="form-error" role="alert" id="username-error">{error}</p>}
    <button className="button primary large" disabled={busy || username.trim().toLowerCase() === current}>{busy ? "Saving..." : "Save username"}</button>
  </form>;
}
