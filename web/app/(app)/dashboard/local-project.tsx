"use client";
import { useNotify } from "@/components/toast";
import { Check, Copy, KeyRound, ShieldCheck } from "@/components/icons";
import { useState } from "react";
import { api } from "@/lib/api";

// Encrypted .env files section on every project's Secrets page. A project
// may also hold a file-encryption key so the CLI can encrypt/decrypt .env
// files locally; creating and fetching that key is audit-logged.

const STEPS = (name: string) => [
  { title: "Link this folder", command: "envi init --project " + name },
  { title: "Encrypt your .env in place", command: "envi encrypt" },
  { title: "Install the guard, then commit .env", command: "envi hooks install && git add .env" },
  { title: "Run your app without decrypting on disk", command: "envi run --file .env -- npm start" },
];

function CommandRow({ command }: { command: string }) {
  const notify = useNotify();
  const [copied, setCopied] = useState(false);
  return (
    <div className="lp-row">
      <code>{command}</code>
      <button
        type="button"
        className="icon-btn"
        aria-label={"Copy: " + command}
        title="Copy command"
        onClick={() => {
          void Promise.resolve().then(() => navigator.clipboard.writeText(command)).then(() => {
            setCopied(true);
            notify("Command copied");
            setTimeout(() => setCopied(false), 1600);
          }).catch(() => notify("Could not copy the command.", "error"));
        }}
      >
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      </button>
    </div>
  );
}

export default function LocalProjectPanel({ projectId, projectName, hasFileKey, refresh }: {
  projectId: string; projectName: string; hasFileKey: boolean; refresh: () => Promise<void> | void;
}) {
  const notify = useNotify();
  const [busy, setBusy] = useState(false);
  const steps = STEPS(projectName);
  async function createKey() {
    setBusy(true);
    try {
      await api(`/projects/${projectId}/file-key`, { method: "POST" });
      notify("Encryption key created. It is in the audit log.");
      await refresh();
    } catch (e) {
      notify(e instanceof Error ? e.message : "Could not create the key.", "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="lp">
      <header className="lp-head">
        <div>
          <p className="lp-eyebrow">Encrypted .env files</p>
          <h2>{projectName}</h2>
          <p className="lp-lede">
            Keep a <code>.env</code> file in your repo, encrypted in place and safe to
            commit. Envi stores the encryption key that opens it, and every key
            creation and fetch is reported in the audit log.
          </p>
        </div>
        {hasFileKey ? <span className="badge">Key stored · audited</span> : <button type="button" className="button accent" disabled={busy} onClick={createKey}>{busy ? "Creating…" : "Create encryption key"}</button>}
      </header>

      <dl className="lp-status">
        <div>
          <dt><KeyRound aria-hidden="true" />Encryption key</dt>
          <dd>{hasFileKey ? "Stored in Envi, sealed" : "Not created yet"}</dd>
        </div>
        <div>
          <dt><ShieldCheck aria-hidden="true" />Secret values in Envi</dt>
          <dd>Encrypted file values never leave your machine unencrypted</dd>
        </div>
      </dl>

      <section className="lp-steps" aria-label="Set up encrypted env files">
        <h3>Set it up</h3>
        <ol>
          {steps.map((s, i) => (
            <li key={s.title}>
              <span className="lp-step-num">{i + 1}</span>
              <div>
                <strong>{s.title}</strong>
                <CommandRow command={s.command} />
              </div>
            </li>
          ))}
        </ol>
        <p className="lp-note">
          To look at the values, run <code>envi decrypt</code> — it turns <code>.env</code> back
          into plaintext on your machine, so re-encrypt (<code>envi encrypt</code>) before
          committing. Or skip decrypting entirely with <code>envi run --file .env -- &lt;command&gt;</code>,
          which injects them in memory. The git hook stops any commit that would include a
          plaintext <code>.env</code>.{" "}
          <a href="/docs/cli">CLI docs</a>
        </p>
      </section>
    </div>
  );
}
