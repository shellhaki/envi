"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Check, Clipboard, Plus, Trash2 } from "@/components/icons";
import Select from "@/components/select";
import Sheet from "@/components/sheet";
import Toast from "@/components/toast";
import { api } from "@/lib/api";
import { leave } from "@/lib/sheet";

type ApiKey = {
  id: string;
  name: string;
  permission: string;
  secret?: string;
  expires_at: string | null;
  last_used_at: string | null;
  created_at: string;
};

// How long a freshly created secret stays in the DOM before it is cleared.
const SECRET_REVEAL_MS = 60_000;

const PERMISSIONS = [
  { value: "read", label: "Read — view secrets" },
  { value: "write", label: "Write — view and change secrets" },
  { value: "manage", label: "Manage — everything you can do" },
];

const EXPIRY = [
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
  { value: "365", label: "1 year" },
  { value: "0", label: "Never expires" },
];

/**
 * Create, list and revoke personal API keys.
 *
 * The secret is returned once, by the only response that will ever contain it,
 * so a freshly created key is shown in place rather than disappearing into a
 * toast, and is cleared from the DOM after a short window (SECRET_REVEAL_MS).
 */
export default function ApiKeys() {
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<ApiKey>();
  const [copied, setCopied] = useState(false);
  const [revoking, setRevoking] = useState("");
  // Select is controlled, and mirrors its value into a hidden input for forms.
  const [permission, setPermission] = useState("read");
  const [days, setDays] = useState("90");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loadError, setLoadError] = useState("");
  const [pendingRevoke, setPendingRevoke] = useState<ApiKey>();
  const revealRef = useRef<HTMLDivElement>(null);
  const pendingRevokeRef = useRef<ApiKey | undefined>(undefined);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (copyTimer.current) clearTimeout(copyTimer.current); }, []);
  useEffect(() => { pendingRevokeRef.current = pendingRevoke; }, [pendingRevoke]);
  const revokeButtonRefs = useRef(new Map<string, HTMLButtonElement>());
  const newKeyRef = useRef<HTMLButtonElement>(null);

  const load = useCallback(() => {
    setLoading(true);
    setLoadError("");
    api<ApiKey[]>("/me/api-keys")
      .then((x) => setKeys(x ?? []))
      .catch((e) => setLoadError(e.message))
      .finally(() => setLoading(false));
  }, []);
  // Deferred past the render commit, as the dashboard does: calling setState
  // straight from an effect body kicks off a cascading render.
  useEffect(() => {
    const id = requestAnimationFrame(() => load());
    return () => cancelAnimationFrame(id);
  }, [load]);
  // The one-time secret is the only copy, so move focus to it when it appears:
  // the create form unmounts, and keyboard/screen-reader users need to land on it.
  useEffect(() => {
    if (created) revealRef.current?.focus();
  }, [created]);

  // Dismissing the reveal or cancelling the form unmounts the focused
  // element, so return focus to the "New API key" button instead of <body>.
  const dismissCreated = useCallback(() => {
    setCreated(undefined);
    requestAnimationFrame(() => newKeyRef.current?.focus());
  }, []);
  const cancelCreating = useCallback(() => {
    setCreating(false);
    requestAnimationFrame(() => newKeyRef.current?.focus());
  }, []);

  // Clear a revealed secret from the DOM after a short window instead of
  // leaving the only copy on screen (and readable) until dismissed by hand.
  useEffect(() => {
    if (!created) return;
    const id = setTimeout(() => dismissCreated(), SECRET_REVEAL_MS);
    return () => clearTimeout(id);
  }, [created, dismissCreated]);

  const cancelRevoke = useCallback(() => {
    const id = pendingRevoke?.id;
    // A leave() timer from an earlier sheet can fire after another key's
    // revoke sheet has opened; only the sheet this closure belongs to may clear.
    if (!id || pendingRevokeRef.current?.id !== id) return;
    setPendingRevoke(undefined);
    requestAnimationFrame(() => revokeButtonRefs.current.get(id)?.focus());
  }, [pendingRevoke]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const key = await api<ApiKey>("/me/api-keys", {
        method: "POST",
        body: JSON.stringify({
          name: String(form.get("name") ?? "").trim(),
          permission,
          ttl_seconds: Number(days) * 24 * 60 * 60,
        }),
      });
      setCreated(key);
      setCreating(false);
      setCopied(false);
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function revoke(key: ApiKey) {
    setRevoking(key.id);
    try {
      await api(`/me/api-keys/${key.id}`, { method: "DELETE" });
      setPendingRevoke(undefined);
      // load() below unmounts this key's Revoke button, so Sheet cannot
      // restore focus to it; land on the stable New API key button instead.
      requestAnimationFrame(() => newKeyRef.current?.focus());
      setNotice(`Revoked ${key.name}. Anything signed in with it is signed out.`);
      load();
    } catch (e) {
      setPendingRevoke(undefined);
      setError((e as Error).message);
    } finally {
      setRevoking("");
    }
  }

  async function copy(secret: string) {
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 1600);
    } catch {
      setError("Couldn't copy. Select the key and copy it manually.");
    }
  }

  return (
    <>
      {created && (
        <div className="key-reveal" tabIndex={-1} ref={revealRef} aria-labelledby="key-reveal-title">
          <strong id="key-reveal-title">{created.name} is ready</strong>
          <p>Copy it now. This is the only time it is shown, because only a hash of it is stored.</p>
          <div className="key-secret">
            <code>{created.secret}</code>
            <button type="button" className="button secondary" onClick={() => copy(created.secret ?? "")}>
              {copied ? <Check /> : <Clipboard />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <button type="button" className="button ghost" onClick={dismissCreated}>
            Done
          </button>
        </div>
      )}

      {creating ? (
        <form className="key-form" onSubmit={create}>
          <label>
            Name
            <input name="name" required autoFocus placeholder="laptop, ci, staging-server" />
          </label>
          <div className="field">
            <span>Permission</span>
            <Select name="permission" ariaLabel="Permission" value={permission} onChange={setPermission} options={PERMISSIONS} />
          </div>
          <div className="field">
            <span>Expires</span>
            <Select name="days" ariaLabel="Expires" value={days} onChange={setDays} options={EXPIRY} />
          </div>
          <div className="key-form-actions">
            <button className="button primary" disabled={busy}>
              {busy ? "Creating..." : "Create key"}
            </button>
            <button type="button" className="button ghost" onClick={cancelCreating} disabled={busy}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <button type="button" className="button secondary" ref={newKeyRef} onClick={() => setCreating(true)}>
          <Plus />
          New API key
        </button>
      )}

      {loading ? (
        <ul className="key-list key-skeleton" aria-busy="true" aria-label="Loading API keys">
          <li aria-hidden="true" />
          <li aria-hidden="true" />
        </ul>
      ) : loadError ? (
        <div className="key-error">
          <p role="alert">Couldn&apos;t load API keys. {loadError}</p>
          <button type="button" className="button secondary" onClick={() => load()}>
            Try again
          </button>
        </div>
      ) : keys.length === 0 ? (
        <div className="key-empty">
          <strong>No API keys yet</strong>
          <span>Scripts and tools sign in with a key instead of your password.</span>
        </div>
      ) : (
        <ul className="key-list">
          {keys.map((key) => (
            <li key={key.id} className={expired(key) ? "expired" : undefined}>
              <span className="key-name">
                <span className="key-name-row">
                  <strong>{key.name}</strong>
                  {expired(key) && <span className="badge pending">Expired</span>}
                </span>
                <small>
                  {key.permission} · {describeExpiry(key)} · {describeLastUsed(key)}
                </small>
              </span>
              <button
                type="button"
                className="button ghost danger-text"
                ref={(el) => {
                  if (el) revokeButtonRefs.current.set(key.id, el);
                  else revokeButtonRefs.current.delete(key.id);
                }}
                onClick={() => setPendingRevoke(key)}
                disabled={revoking === key.id}
                aria-label={`Revoke ${key.name}`}
                aria-haspopup="dialog"
              >
                <Trash2 />
                {revoking === key.id ? "Revoking..." : "Revoke"}
              </button>
            </li>
          ))}
        </ul>
      )}

      {pendingRevoke && (
        <Sheet
          title={`Revoke “${pendingRevoke.name}”?`}
          sub={`Anything signed in with “${pendingRevoke.name}” is signed out. This cannot be undone.`}
          onClose={cancelRevoke}
          busy={revoking === pendingRevoke.id}
        >
          <div className="dialog-actions">
            <button
              type="button"
              className="button ghost"
              autoFocus
              onClick={() => leave(cancelRevoke)()}
              disabled={revoking === pendingRevoke.id}
            >
              Cancel
            </button>
            <button
              type="button"
              className="button danger"
              onClick={() => void revoke(pendingRevoke)}
              disabled={revoking === pendingRevoke.id}
            >
              {revoking === pendingRevoke.id ? "Revoking..." : "Revoke key"}
            </button>
          </div>
        </Sheet>
      )}

      <div className="toast-stack">
        {error && <Toast key={"e" + error} kind="error" message={error} onClose={() => setError("")} />}
        {notice && <Toast key={"n" + notice} kind="notice" message={notice} onClose={() => setNotice("")} />}
      </div>
    </>
  );
}

function expired(key: ApiKey) {
  return key.expires_at !== null && new Date(key.expires_at) < new Date();
}

function describeExpiry(key: ApiKey) {
  if (key.expires_at === null) return "never expires";
  const when = new Date(key.expires_at);
  if (when < new Date()) return "expired";
  return `expires ${when.toLocaleDateString()}`;
}

function describeLastUsed(key: ApiKey) {
  return key.last_used_at ? `last used ${new Date(key.last_used_at).toLocaleDateString()}` : "never used";
}
