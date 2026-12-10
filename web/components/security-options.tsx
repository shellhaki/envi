"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import RecoveryKey from "@/components/recovery-key";
import { api } from "@/lib/api";

// RememberDevices: whether a browser or CLI that passed every step may skip the authenticator code for 30
// days. Off by default.
export function RememberDevices({ on }: { on: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState(on); const [error, setError] = useState("");
  async function change(next: boolean) {
    setValue(next); setError("");
    try { await api("/me/security", { method: "PUT", body: JSON.stringify({ remember_devices: next }) }); router.refresh(); }
    catch (e) { setValue(!next); setError((e as Error).message); }
  }
  return <>{error && <p className="form-error">{error}</p>}<label className="toggle"><input type="checkbox" checked={value} onChange={(e) => change(e.target.checked)} /> {value ? "On" : "Off"}</label></>;
}

// NewRecoveryKey replaces the recovery key; the old one stops working.
export function NewRecoveryKey({ keyInSession }: { keyInSession: boolean }) {
  const [value, setValue] = useState(""); const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  if (!keyInSession) return <p className="form-note">Sign in with your password to make a new one.</p>;
  if (value) return <RecoveryKey value={value} onDone={() => setValue("")} doneLabel="Done" />;
  async function make() {
    if (!confirm("Make a new recovery key? The old one stops working.")) return;
    setBusy(true); setError("");
    try { setValue((await api<{ recovery_key: string }>("/me/recovery-key", { method: "POST" })).recovery_key); }
    catch (e) { setError((e as Error).message); }
    setBusy(false);
  }
  return <>{error && <p className="form-error">{error}</p>}<button className="button secondary" onClick={make} disabled={busy}>Make a new recovery key</button></>;
}
