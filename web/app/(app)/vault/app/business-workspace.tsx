"use client";

import { useState, type FormEvent } from "react";
import { ArrowLeft, Building2, ChevronRight, FolderLock, Search } from "@/components/icons";
import Sheet from "@/components/sheet";
import { BusinessCreate, BusinessFeedback, BusinessLoading, useBusinessAction } from "./business-controls";
import { businessHref, companiesUrl, permissions, useBusinessData, type Company, type CompanyDetail, type Person } from "./business-data";
import BusinessActivity from "./business-activity";
import BusinessInvitation from "./business-invitation";
import BusinessVault from "./business-vault";
import "./business.css";

function CompanyIndex() {
  const { data, error, reload } = useBusinessData<Company[]>(companiesUrl);
  const [query, setQuery] = useState("");
  const companies = data?.filter(company => company.name.toLowerCase().includes(query.trim().toLowerCase())) ?? [];
  return <>
    <div className="vw-page-head">
      <div><h1>Companies</h1><p className="vw-description">Company vaults and team access.</p></div>
      {data && <BusinessCreate button="New company" title="Create company" field="Company name" endpoint={companiesUrl}
        onSaved={company => window.location.assign(businessHref(company.id))} />}
    </div>
    {!data ? <BusinessLoading error={error} next={businessHref()} retry={reload} /> :
      <section className="vw-panel" aria-label="Companies">
        {data.length > 0 && <div className="vw-toolbar">
          <div className="vw-search">
            <Search aria-hidden="true" />
            <input type="search" aria-label="Search companies" placeholder="Search companies" value={query}
              onChange={event => setQuery(event.currentTarget.value)} />
          </div>
          <span role="status">{companies.length} {companies.length === 1 ? "company" : "companies"}</span>
        </div>}
        {companies.length ? <ul>{companies.map(company => <li key={company.id}>
          <a className="vw-client-row" href={businessHref(company.id)}>
            <span className="vb-icon"><Building2 aria-hidden="true" /></span>
            <span className="vw-client-name"><strong>{company.name}</strong></span>
            <span className="vw-status">{company.owner ? "Owner" : "Member"}</span><ChevronRight aria-hidden="true" />
          </a>
        </li>)}</ul> : data.length ? <div className="vw-empty">
          <h2>No matching companies</h2>
          <button type="button" className="button secondary" onClick={() => setQuery("")}>Clear search</button>
        </div> : <div className="vw-empty"><h2>No companies yet</h2><p>Create a company to try vaults and group access.</p></div>}
      </section>}
  </>;
}

function People({ company, path, reload }: { company: CompanyDetail; path: string; reload: () => void }) {
  const [selected, select] = useState<Person>();
  const action = useBusinessAction(reload);
  function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    void action.send(path + "/invites", "POST", { email: new FormData(form).get("email") }, "Invitation emailed.", () => form.reset());
  }
  return <section className="vw-panel vb-section" aria-labelledby="vb-people">
    <h2 id="vb-people">People</h2>
    <p>Employees join after signing in and entering the emailed code. Assign vault access after they join.</p>
    <form className="vb-inline vb-employee-invite" onSubmit={invite}>
      <label>Employee email<input type="email" name="email" required placeholder="teammate@example.com" maxLength={254} /></label>
      <button className="button accent" disabled={action.busy}>Send invitation</button>
    </form>
    <BusinessFeedback {...action} />
    <h3 className="vb-people-heading">Pending invitations</h3>
    {company.invitations.length ? <ul>{company.invitations.map(invitation => {
      const status = !invitation.sent_at ? "Email pending" : new Date(invitation.expires_at) <= new Date() ? "Expired" : "Invited";
      return <li className="vb-person" key={invitation.id}>
        <div><strong>{invitation.email}</strong><small>{status}</small></div>
        <div className="vb-invite-actions">
          <button className="button ghost" type="button" disabled={action.busy}
            onClick={() => void action.send(path + "/invites", "POST", { email: invitation.email }, "Invitation emailed.")}>Resend</button>
          <button className="button ghost" type="button" disabled={action.busy}
            aria-label={`Cancel invitation for ${invitation.email}`}
            onClick={() => void action.send(path + "/invites/" + invitation.id, "DELETE", undefined, "Invitation canceled.")}>Cancel invitation</button>
        </div>
      </li>;
    })}</ul> : <p>No pending invitations.</p>}
    <h3 className="vb-people-heading">Employees</h3>
    {company.people.length ? <ul>{company.people.map(person => <li className="vb-person" key={person.id}>
      <strong>{person.email}</strong>
      <button type="button" className="button ghost" aria-label={`Offboard ${person.email}`} onClick={() => { action.clear(); select(person); }}>Offboard</button>
    </li>)}</ul> : <p>No employees have accepted yet.</p>}
    {selected && <Sheet title="Offboard employee" busy={action.busy} onClose={() => select(undefined)}>
      <p>{selected.email} will lose group and direct access to this company’s vaults. Their Envi account remains active.</p>
      <BusinessFeedback error={action.error} />
      <button type="button" className="button secondary" disabled={action.busy}
        onClick={() => void action.send(path + "/people/" + selected.id, "DELETE", undefined, "Employee offboarded.", () => select(undefined))}>
        Confirm offboarding
      </button>
    </Sheet>}
  </section>;
}

function Groups({ company, path, reload }: { company: CompanyDetail; path: string; reload: () => void }) {
  const action = useBusinessAction(reload);
  const people = new Map(company.people.map(person => [person.id, person.email]));
  return <>
    <div className="vw-page-head vb-section-head">
      <div><h2>Groups</h2><p>Assign people to groups, then grant the group access to a vault.</p></div>
      <BusinessCreate button="New group" title="Create group" field="Group name" endpoint={path + "/groups"} onSaved={reload} />
    </div>
    <BusinessFeedback {...action} />
    {company.groups.length === 0 ? <p>No groups yet.</p> : <div className="vb-panels">
      {company.groups.map(group => {
        const eligible = company.people.filter(person => !group.members.includes(person.id));
        const groupPath = `${path}/groups/${group.id}/people/`;
        return <section className="vw-panel vb-section" key={group.id}>
          <h3>{group.name}</h3>
          {group.members.length ? <ul>{group.members.map(person => <li className="vb-person" key={person}>
            <strong>{people.get(person)}</strong>
            <button type="button" className="button ghost" disabled={action.busy}
              aria-label={`Remove ${people.get(person)} from ${group.name}`}
              onClick={() => void action.send(groupPath + person, "DELETE", undefined, "Group membership removed.")}>Remove</button>
          </li>)}</ul> : <p>No members yet.</p>}
          {eligible.length > 0 && <form className="vb-inline" onSubmit={event => {
            event.preventDefault();
            const form = event.currentTarget;
            const id = String(new FormData(form).get("person"));
            void action.send(groupPath + encodeURIComponent(id), "PUT", undefined, "Group member added.", () => form.reset());
          }}>
            <label>Company member<select name="person" defaultValue="" required>
              <option value="" disabled>Choose a person</option>{eligible.map(person => <option key={person.id} value={person.id}>{person.email}</option>)}
            </select></label>
            <button className="button secondary" disabled={action.busy}>Add to group</button>
          </form>}
        </section>;
      })}
    </div>}
  </>;
}

function CompanyWorkspace({ id, vaultId, section }: { id: string; vaultId?: string; section?: string }) {
  const path = companiesUrl + "/" + encodeURIComponent(id);
  const { data, error, reload } = useBusinessData<CompanyDetail>(path);
  if (!data) return <><h1>Business</h1><BusinessLoading error={error} next={businessHref(id, vaultId, section)} retry={reload} /></>;
  if (vaultId) return <BusinessVault company={data} path={path} id={vaultId} />;
  const current = data.owner && (section === "people" || section === "groups" || section === "activity") ? section : "vaults";
  return <>
    <a className="vw-back" href={businessHref()}><ArrowLeft aria-hidden="true" />Companies</a>
    <div className="vw-page-head"><div><h1>{data.name}</h1><p className="vw-description">Business · {data.owner ? "Owner" : "Member"} · Sample data</p></div></div>
    <nav className="vb-tabs" aria-label="Company sections">
      <a href={businessHref(id)} aria-current={current === "vaults" ? "page" : undefined}>Vaults</a>
      {data.owner && <>
        <a href={businessHref(id, undefined, "people")} aria-current={current === "people" ? "page" : undefined}>People</a>
        <a href={businessHref(id, undefined, "groups")} aria-current={current === "groups" ? "page" : undefined}>Groups</a>
        <a href={businessHref(id, undefined, "activity")} aria-current={current === "activity" ? "page" : undefined}>Activity</a>
      </>}
    </nav>
    {current === "people" ? <People company={data} path={path} reload={reload} /> : current === "groups" ?
      <Groups company={data} path={path} reload={reload} /> : current === "activity" ?
      <BusinessActivity company={id} path={path} /> : <>
        <div className="vw-page-head vb-section-head">
          <div><h2>Company vaults</h2><p>Company sample items and their access permissions.</p></div>
          {data.owner && <BusinessCreate button="New vault" title="Create company vault" field="Vault name" endpoint={path + "/vaults"}
            onSaved={vault => window.location.assign(businessHref(id, vault.id))} />}
        </div>
        <section className="vw-panel" aria-label="Company vaults">
          {data.vaults.length ? <ul>{data.vaults.map(vault => <li key={vault.id}>
            <a className="vw-client-row" href={businessHref(id, vault.id)}>
              <span className="vb-icon"><FolderLock aria-hidden="true" /></span>
              <span className="vw-client-name"><strong>{vault.name}</strong></span>
              <span className="vw-status">{vault.edit ? permissions.edit : vault.view ? permissions.view : permissions.manage}</span>
              <ChevronRight aria-hidden="true" />
            </a>
          </li>)}</ul> : <div className="vw-empty"><h2>No accessible vaults</h2><p>{data.owner ? "Create a vault to get started." : "Ask your company owner for access."}</p></div>}
        </section>
      </>}
  </>;
}

export default function BusinessWorkspace({ id, vaultId, section }: { id?: string; vaultId?: string; section?: string }) {
  return <div className="vb">
    {id && section === "invite" ? <BusinessInvitation key={id} id={id} /> : id ? <CompanyWorkspace key={id} id={id} vaultId={vaultId} section={section} /> : <CompanyIndex />}
  </div>;
}
