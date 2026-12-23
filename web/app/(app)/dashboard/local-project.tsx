"use client";
import { useNotify } from "@/components/toast";
import { Check, Copy } from "@/components/icons";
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
        <p>
          Commit an encrypted <code>.env</code> file to your repo. Envi stores the key that opens it
          and records each use in the audit log.
        </p>
        {!hasFileKey && <button type="button" className="button secondary" disabled={busy} onClick={createKey}>{busy ? "Creating…" : "Create encryption key"}</button>}
      </header>

      <section className="lp-steps" aria-label="Set up encrypted env files">
        <ol>
          {steps.map((s, i) => (
            <li key={s.title}>
              <span className="lp-step-num">{i + 1}.</span>
              <div>
                <strong>{s.title}</strong>
                <CommandRow command={s.command} />
              </div>
            </li>
          ))}
        </ol>
        <p className="lp-note">
          <code>envi decrypt</code> turns the file back into plaintext. Run <code>envi encrypt</code> again
          before you commit. <a href="/docs/cli">CLI docs</a>
        </p>
      </section>
    </div>
  );
}
