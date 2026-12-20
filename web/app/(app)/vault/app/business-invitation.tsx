"use client";

import { ArrowLeft, ShieldCheck } from "@/components/icons";
import { BusinessFeedback, BusinessLoading, useBusinessAction } from "./business-controls";
import { businessHref, companiesUrl, useBusinessData } from "./business-data";

export default function BusinessInvitation({ id }: { id: string }) {
  const path = companiesUrl + "/" + encodeURIComponent(id);
  const { data, error, reload } = useBusinessData<{ name: string; email: string }>(path + "/invitation");
  const action = useBusinessAction(() => {});
  const next = businessHref(id, undefined, "invite");

  return <>
    <a className="vw-back" href={businessHref()}><ArrowLeft aria-hidden="true" />Companies</a>
    <h1>{data ? `Join ${data.name}` : "Company invitation"}</h1>
    {!data ? <BusinessLoading error={error} next={next} retry={reload} /> : <>
      <p className="vw-description">Verify the invitation sent to {data.email}. The company owner assigns vault access separately.</p>
      <form className="vw-panel vb-invitation vw-editor" onSubmit={event => {
        event.preventDefault();
        const code = new FormData(event.currentTarget).get("code");
        void action.send(path + "/invites/accept", "POST", { code }, "", () => window.location.assign(businessHref(id)));
      }}>
        <label htmlFor="vb-invite-code">Email invitation code</label>
        <input id="vb-invite-code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{8}" placeholder="8-digit code" maxLength={8} required />
        <BusinessFeedback error={action.error} />
        <button className="button accent" type="submit" disabled={action.busy}><ShieldCheck aria-hidden="true" />{action.busy ? "Checking…" : "Accept invitation"}</button>
      </form>
    </>}
  </>;
}
