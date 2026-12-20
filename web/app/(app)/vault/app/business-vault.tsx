"use client";

import { useState, type FormEvent } from "react";
import { ArrowLeft, Eye, EyeOff, FileText, KeyRound } from "@/components/icons";
import Sheet from "@/components/sheet";
import { BusinessFeedback, BusinessLoading, useBusinessAction } from "./business-controls";
import { businessHref, permissions, useBusinessData, type CompanyDetail, type Item, type VaultDetail } from "./business-data";

function SampleDetail({ path, close, editable, onRemove }: { path: string; close: () => void; editable: boolean; onRemove: () => void }) {
  const { data, error } = useBusinessData<Item>(path);
  const [password, setPassword] = useState("");
  const action = useBusinessAction(() => {});
  const detail = data;
  return <Sheet title={detail?.title ?? "Sample item"} busy={action.busy} onClose={close}>
    {!detail ? <p role={error ? "alert" : "status"}>{error?.message ?? "Opening sample…"}</p> : <>
      {detail.kind === "login" && <dl className="vw-website-fields">
        <div><dt>Website</dt><dd><a href={detail.website}>{detail.website}</a></dd></div>
        <div><dt>Username</dt><dd>{detail.username}</dd></div>
        <div><dt>Sample password</dt><dd className="vb-password">
          <code aria-label={password ? undefined : "Password hidden"}>{password || "••••••••••••"}</code>
          <button type="button" className="button secondary" disabled={action.busy} onClick={() => {
            if (password) setPassword("");
            else void action.send<{ password: string }>(path + "/reveal", "POST", undefined, "", result => setPassword(result.password));
          }}>{password ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}{password ? "Hide" : "Reveal"}</button>
        </dd></div>
      </dl>}
      <p>{detail.note}</p>
      <BusinessFeedback {...action} />
      {editable && <button type="button" className="button secondary" disabled={action.busy}
        onClick={() => void action.send(path, "DELETE", undefined, "", onRemove)}>Remove sample</button>}
    </>}
  </Sheet>;
}

function AccessPanel({ company, vault, resource, reload }: { company: CompanyDetail; vault: VaultDetail; resource: string; reload: () => void }) {
  const action = useBusinessAction(reload);
  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const [principal, id] = String(fields.get("principal")).split(":");
    void action.send(resource + "/grants", "POST", { principal, id, permission: fields.get("permission") }, "Access granted.", () => form.reset());
  }
  return <section className="vw-panel vb-section" aria-labelledby="vb-access">
    <h2 id="vb-access">Access</h2>
    <p>{company.owner ? "View opens samples. Edit also adds and removes them. Manage access can review and revoke View and Edit grants."
      : "Manage access lets you review and revoke View and Edit grants. It grants no access to vault contents."}</p>
    {company.owner && (company.groups.length > 0 || company.people.length > 0) && <form className="vb-inline" onSubmit={add}>
      <label>Group or person<select name="principal" defaultValue="" required>
        <option value="" disabled>Choose a group or person</option>
        <optgroup label="Groups">{company.groups.map(group => <option key={group.id} value={"group:" + group.id}>{group.name}</option>)}</optgroup>
        <optgroup label="People">{company.people.map(person => <option key={person.id} value={"person:" + person.id}>{person.email}</option>)}</optgroup>
      </select></label>
      <label>Permission<select name="permission" defaultValue="view">
        {Object.entries(permissions).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
      </select></label>
      <button className="button accent" disabled={action.busy}>Grant access</button>
    </form>}
    <BusinessFeedback {...action} />
    {vault.grants.length ? <ul>{vault.grants.map(grant => <li key={grant.id} className="vb-person">
      <strong>{grant.principal}</strong>
      <span className="vw-status">{permissions[grant.permission]}</span>
      {(company.owner || grant.permission !== "manage") && <button type="button" className="button ghost" disabled={action.busy}
        aria-label={`Revoke ${permissions[grant.permission]} for ${grant.principal}`}
        onClick={() => void action.send(resource + "/grants/" + grant.id, "DELETE", undefined, "Access revoked.")}>Revoke</button>}
    </li>)}</ul> : <p>No vault grants yet.</p>}
  </section>;
}

export default function BusinessVault({ company, path, id }: { company: CompanyDetail; path: string; id: string }) {
  const resource = path + "/vaults/" + encodeURIComponent(id);
  const { data: vault, error, reload } = useBusinessData<VaultDetail>(resource);
  const action = useBusinessAction(reload);
  const [opened, open] = useState<string>();
  if (!vault) return <><h1>Company vault</h1><BusinessLoading error={error} next={businessHref(company.id, id)} retry={reload} /></>;
  const choices = vault.catalog.filter(sample => !vault.items.some(item => item.key === sample.key));
  return <>
    <a className="vw-back" href={businessHref(company.id)}><ArrowLeft aria-hidden="true" />{company.name}</a>
    <h1>{vault.name}</h1>
    <p className="vw-description">Company-owned · Sample data</p>
    <div className="vb-panels">
      {vault.view ? <section className="vw-panel vb-section" aria-labelledby="vb-items">
        <h2 id="vb-items">Vault items</h2>
        {vault.edit && choices.length > 0 && <form className="vb-inline" onSubmit={event => {
          event.preventDefault();
          const form = event.currentTarget;
          void action.send(resource + "/items", "POST", { sample_key: new FormData(form).get("sample") }, "Sample added.", () => form.reset());
        }}>
          <label>Fictional sample<select name="sample" defaultValue="" required>
            <option value="" disabled>Choose a sample</option>
            {choices.map(sample => <option key={sample.key} value={sample.key}>{sample.title}</option>)}
          </select></label>
          <button className="button accent" disabled={action.busy}>Add sample</button>
        </form>}
        <BusinessFeedback {...action} />
        {vault.items.length ? <ul>{vault.items.map(item => <li key={item.id} className="vb-item">
          <button className="button ghost" type="button" onClick={() => open(item.id)}>
            {item.kind === "login" ? <KeyRound aria-hidden="true" /> : <FileText aria-hidden="true" />}{item.title}
          </button>
        </li>)}</ul> : <p>No samples yet.</p>}
      </section> : <section className="vw-panel vb-section"><h2>Vault contents locked</h2><p>You can manage grants. Viewing items needs a separate View or Edit grant.</p></section>}
      {vault.manage && <AccessPanel company={company} vault={vault} resource={resource} reload={reload} />}
    </div>
    {opened && vault.view && <SampleDetail key={opened} path={resource + "/items/" + opened} close={() => open(undefined)}
      editable={vault.edit} onRemove={() => { open(undefined); reload(); }} />}
  </>;
}
