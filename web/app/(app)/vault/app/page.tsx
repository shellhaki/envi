import type { Metadata } from "next";
import { Activity, ArrowRight, FolderLock, House, Users } from "lucide-react";
import BusinessWorkspace from "./business-workspace";
import AgencyActivity from "./agency-activity";
import AgencyClients from "./agency-clients";
import PersonalVault from "./personal-vault";
import PersonalSharedVaults from "./personal-shared-vaults";
import WorkspaceSwitcher from "./switcher";
import { workspaceFor, workspaceHref } from "./workspaces";
import Brand from "@/components/brand";
import ThemeToggle from "@/components/theme-toggle";
import "./workspace.css";

export const metadata: Metadata = {
  title: "Workspace | Envi Vault",
  robots: { index: false, follow: false },
};

type SearchParams = Promise<{ workspace?: string; view?: string; client?: string; website?: string; vault?: string; company?: string; section?: string }>;

export default async function VaultWorkspace({ searchParams }: { searchParams: SearchParams }) {
  const query = await searchParams;
  const workspace = workspaceFor(query.workspace);
  const agency = workspace.type === "Agency";
  const personal = workspace.type === "Personal";
  const business = workspace.type === "Business";
  const companyId = typeof query.company === "string" ? query.company : undefined;
  const section = typeof query.section === "string" ? query.section : undefined;
  const shared = personal && query.view === "shared";
  const sharedId = typeof query.vault === "string" ? query.vault : undefined;
  const view = !agency || query.view === "home" ? "home" : query.view === "activity" ? "activity" : "clients";
  const clientId = typeof query.client === "string" ? query.client : undefined;
  const websiteId = typeof query.website === "string" ? query.website : undefined;
  return <div className="vault-workspace">
    <a className="lp-skip-link" href="#vault-main">Skip to content</a>
    <header className="vw-header">
      <div className="vw-brand"><Brand /><span>Vault</span></div>
      <div className="vw-header-actions"><ThemeToggle /></div>
    </header>
    <div className="vw-body">
      <aside className="vw-sidebar">
        <WorkspaceSwitcher workspace={workspace} />
        <nav className="vw-nav" aria-label="Workspace">
          <a href={workspaceHref(workspace, "home")} aria-current={view === "home" && !shared ? "page" : undefined}><House aria-hidden="true" />{personal ? "My Vault" : business ? "Companies" : "Overview"}</a>
          {personal && <a href="?workspace=personal&view=shared" aria-current={shared ? "page" : undefined}><FolderLock aria-hidden="true" />Shared vaults</a>}
          {agency && <>
            <a href={workspaceHref(workspace, "clients")} aria-current={view === "clients" ? "page" : undefined}><Users aria-hidden="true" />Clients</a>
            <a href={workspaceHref(workspace, "activity")} aria-current={view === "activity" ? "page" : undefined}><Activity aria-hidden="true" />Activity</a>
          </>}
        </nav>
      </aside>
      <main className="vw-main" id="vault-main">
        {business ? <BusinessWorkspace key={companyId} id={companyId} vaultId={sharedId} section={section} /> : personal ? shared ? <PersonalSharedVaults key={sharedId} id={sharedId} /> : <PersonalVault /> : view === "activity" ? <AgencyActivity workspace={workspace} /> : view === "clients" ? <AgencyClients workspace={workspace} clientId={clientId} websiteId={websiteId} /> : <>
          <h1>{workspace.name}</h1>
          <p className="vw-description">{workspace.type} workspace</p>
          {agency && <a className="button secondary" href={workspaceHref(workspace, "clients")}>View clients <ArrowRight aria-hidden="true" /></a>}
        </>}
      </main>
    </div>
  </div>;
}
