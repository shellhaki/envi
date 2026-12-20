import type { Metadata } from "next";
import LegalPage, { supportUrl } from "../legal/legal-page";

export const metadata: Metadata = {
  title: "Vercel Integration Privacy Policy · Envi",
  description: "How Envi handles data when you connect your Vercel account.",
};

export default function PrivacyPage() {
  return (
    <LegalPage title="Vercel Integration Privacy Policy">
      <p>This notice covers the Envi Cloud integration for Vercel. The operator of Envi Cloud handles the installation and the data used to operate it.</p>

      <h2>Information the integration accesses</h2>
      <p>Envi uses your workspace identity, Vercel installation and team identifiers, account authorization and permissions, and the identifiers and names of selected projects, environments and deployments. When you enable variable import or sync, Envi processes variable names, targets, and the values authorized for that operation. Vercel write-only values must be entered separately if Envi needs to manage them. Envi may record operational details such as timestamps, deployment IDs and sync outcomes.</p>

      <h2>How Envi uses and shares this data</h2>
      <p>Envi uses the connection to link your workspace to Vercel, operate import and sync, trigger deployments you enable, troubleshoot issues, and protect the connection from misuse. Envi sends variable values to Vercel when you authorize syncing them. Hosting and storage providers process data when they run Envi Cloud. Vercel handles data it receives under its own <a href="https://vercel.com/legal/privacy-notice">Privacy Notice</a>.</p>

      <h2>Storage and disconnecting</h2>
      <p>Envi Cloud encrypts stored secret values. Disconnecting the integration or uninstalling it in Vercel stops future access through that installation. Data already imported into your Envi workspace may remain there until you remove it. Copies already sent to Vercel are managed in Vercel. Operational records and backups may be retained for security, troubleshooting and service recovery.</p>

      <h2>Privacy requests</h2>
      <p>To ask about access, correction or deletion of your information, request a private contact channel through the <a href={supportUrl}>Envi issue tracker</a>. Include only enough information to make contact. Keep secret values, tokens and personal details out of public issues.</p>
    </LegalPage>
  );
}
