// Service tokens: credentials for CI and servers, bound to one environment.
import { Ban, Plus, Ticket } from "lucide-react";
import { useState } from "react";
import { useApp, useIntent } from "../app";
import { envi, errorText, ServiceToken } from "../lib/envi";
import { EXPIRY } from "../lib/format";
import { CopyButton, Empty, Field, Once, PageHead, Segmented, Select, Sheet, SheetButtons } from "../ui";
import { NoProject } from "./Secrets";

export function TokensPage() {
  const app = useApp();
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState(false);
  useIntent("new-token", () => setCreating(true));
  if (!app.project) return <NoProject />;

  const example = "ENVI_TOKEN=… envi run -- npm start";
  return (
    <div className="page">
      <PageHead title="Service tokens" sub="Give CI or a server the secrets of one environment, without a person's sign-in."
        actions={<>
          <button className="button secondary" onClick={() => setRevoking(true)}><Ban />Revoke a token</button>
          <button className="button primary" onClick={() => setCreating(true)} disabled={!app.envs?.length}><Plus />Create token</button>
        </>} />
      <div className="content">
        <Empty icon={<Ticket />} title="Create one per place that runs your code"
          text={<>A token reaches one environment only, read or write, and is shown once. Set it as <code>ENVI_TOKEN</code> where your code runs.</>}
          action={<div className="cli-step wide"><code className="cmd grow">{example}</code><CopyButton value="ENVI_TOKEN=<token> envi run -- npm start" label="Copy the example" /></div>} />
      </div>
      {creating && <CreateSheet close={() => setCreating(false)} />}
      {revoking && <RevokeSheet close={() => setRevoking(false)} />}
    </div>
  );
}

function CreateSheet({ close }: { close: () => void }) {
  const app = useApp();
  const [name, setName] = useState("");
  const [envId, setEnvId] = useState(app.env?.ID ?? "");
  const [permission, setPermission] = useState<"read" | "write">("read");
  const [days, setDays] = useState("90");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [token, setToken] = useState<ServiceToken | null>(null);
  const env = app.envs?.find((e) => e.ID === envId);

  if (token) return (
    <Sheet title="Token created" sub="Copy it now. Envi keeps only a hash, so it can't be shown again." onClose={close}
      footer={(done) => <button type="button" className="button primary" onClick={done}>Done</button>}>
      <Once value={token.Value} note={<>{permission === "write" ? "Reads and writes" : "Reads"} {env?.Name}{token.ExpiresAt ? `, until ${new Date(token.ExpiresAt).toLocaleDateString()}` : ", with no expiry"}.</>} />
      <Field label="Use it in CI"><div className="cli-step"><code className="cmd grow">ENVI_TOKEN=$ENVI_TOKEN envi run -- npm start</code><CopyButton value="envi run -- npm start" /></div></Field>
    </Sheet>
  );

  return (
    <Sheet title="Create a service token" sub="For CI pipelines and servers." onClose={close} busy={busy} dirty={!!name}
      onSubmit={async () => {
        if (!name.trim()) return setError("Give it a name, like where it will be used.");
        setBusy(true); setError("");
        try { setToken(await envi.createServiceToken(app.project!.ID, envId, name.trim(), permission, Number(days) * 86400)); }
        catch (e) { setError(errorText(e)); }
        setBusy(false);
      }}
      footer={(_, cancel) => <SheetButtons cancel={cancel} busy={busy} label="Create token" />}>
      <Field label="Name" hint="Where it will be used."><input className="input" autoFocus placeholder="github-actions" value={name} onChange={(e) => setName(e.target.value)} spellCheck={false} /></Field>
      <Field label="Environment"><Select label="Environment" value={envId} onChange={setEnvId} options={(app.envs ?? []).map((e) => ({ value: e.ID, label: e.Production ? `${e.Name} (production)` : e.Name }))} /></Field>
      <Field label="Access"><Segmented label="Access" value={permission} onChange={setPermission} options={[{ value: "read", label: "Read only" }, { value: "write", label: "Read and write" }]} /></Field>
      <Field label="Expires"><Select label="Expires" value={days} onChange={setDays} options={EXPIRY} /></Field>
      {error && <p className="error-text" role="alert">{error}</p>}
    </Sheet>
  );
}

// Envi stores only a hash of each token, so revoking takes the token itself.
function RevokeSheet({ close }: { close: () => void }) {
  const app = useApp();
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Sheet title="Revoke a service token" sub="Paste the token. Anything using it stops getting secrets at once." onClose={close} busy={busy} dirty={!!token}
      onSubmit={async (done) => {
        setBusy(true); setError("");
        try { await envi.revokeServiceToken(token); app.notify("Token revoked."); setBusy(false); done(); }
        catch (e) { setBusy(false); setError((e as { status?: number }).status === 404 ? "No token of yours matches that." : errorText(e)); }
      }}
      footer={(_, cancel) => <SheetButtons cancel={cancel} busy={busy} label="Revoke" danger disabled={!token.trim()} />}>
      <Field label="Token"><input className="input mono" type="password" autoFocus value={token} onChange={(e) => setToken(e.target.value)} spellCheck={false} /></Field>
      {error && <p className="error-text" role="alert">{error}</p>}
    </Sheet>
  );
}
