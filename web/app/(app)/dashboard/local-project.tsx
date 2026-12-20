"use client";
import { useNotify } from "@/components/toast";
import { Check, Copy, KeyRound, ShieldCheck } from "@/components/icons";
import { useState } from "react";

// The Secrets page for a 'local' project. There are no secret values in Envi
// to list — they live in a CLI-encrypted .env.enc file in the user's repo —
// so instead of the key/value table this page explains the setup and gives
// the exact commands, with copy buttons.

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

export default function LocalProjectPanel({ projectName }: { projectName: string }) {
  const steps = STEPS(projectName);
  return (
    <div className="lp">
      <header className="lp-head">
        <div>
          <p className="lp-eyebrow">Local .env project</p>
          <h2>{projectName}</h2>
          <p className="lp-lede">
            Your secret values never live in Envi. They stay inside your <code>.env</code>{" "}
            file, encrypted in place — safe to commit — and Envi stores only the
            encryption key that opens it.
          </p>
        </div>
        <span className="badge">Key only · no values stored</span>
      </header>

      <dl className="lp-status">
        <div>
          <dt><KeyRound aria-hidden="true" />Encryption key</dt>
          <dd>Stored in Envi, sealed</dd>
        </div>
        <div>
          <dt><ShieldCheck aria-hidden="true" />Secret values in Envi</dt>
          <dd>None — they never leave your machine unencrypted</dd>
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
