// Creating and deleting projects.
import { useState } from "react";
import { useApp } from "../app";
import { envi, errorText } from "../lib/envi";
import { ConfirmSheet, Field, Sheet, SheetButtons } from "../ui";

export function NewProjectSheet({ close }: { close: () => void }) {
  const app = useApp();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Sheet title="New project" sub="It starts with one environment, named default." onClose={close} busy={busy} dirty={!!name}
      onSubmit={async (done) => {
        if (!name.trim()) return setError("Enter a name.");
        setBusy(true); setError("");
        try {
          const p = await envi.createProject(app.me.OrganizationID, name.trim());
          await app.reloadProjects();
          app.pickProject(p.ID);
          app.notify(`Created ${p.Name}.`);
          setBusy(false); done();
        } catch (e) { setBusy(false); setError(errorText(e)); }
      }}
      footer={(_, cancel) => <SheetButtons cancel={cancel} busy={busy} label="Create project" />}>
      <Field label="Project name" hint="Often the name of the app or repository."><input className="input" autoFocus placeholder="acme-api" value={name} onChange={(e) => setName(e.target.value)} spellCheck={false} /></Field>
      {error && <p className="error-text" role="alert">{error}</p>}
    </Sheet>
  );
}

export function DeleteProjectSheet({ close }: { close: () => void }) {
  const app = useApp();
  const p = app.project!;
  return (
    <ConfirmSheet title={`Delete ${p.Name}?`} name={p.Name} action="Delete project"
      warning="Its environments, secrets, history and everyone's access go with it. This can't be undone."
      close={close} run={async () => { await envi.deleteProject(p.ID); await app.reloadProjects(); app.notify(`Deleted ${p.Name}.`); }} />
  );
}
