import type { Metadata } from "next";
import Link from "next/link";
import LegalPage, { supportUrl } from "../legal/legal-page";

export const metadata: Metadata = {
  title: "Vercel Integration End User License Agreement · Envi",
  description: "Terms for using the Envi integration for Vercel.",
};

export default function EulaPage() {
  return (
    <LegalPage title="Vercel Integration End User License Agreement">
      <p>This agreement is between you and the operator of Envi Cloud. It applies to your use of the Envi integration for Vercel. If you install it for an organization, you must have authority to act for that organization and grant access to its projects.</p>

      <h2>License</h2>
      <p>Envi grants you a non-exclusive, worldwide right to use the integration to manage authorized projects and environments while it is connected. Envi retains rights in the integration. You retain rights in your data and give Envi permission to process it to provide the features you enable. Envi’s open-source code is separately available under the <a href="https://github.com/shellhaki/envi/blob/main/LICENSE">MIT License</a>.</p>

      <h2>Project access and deployment</h2>
      <p>When you connect Vercel, you authorize Envi to inspect the installation and the projects you select. Depending on the permissions you grant and features you enable, Envi may read environment variable details and readable values, create or update variables, delete variables it manages, and trigger deployments. Review your environment mappings and deployment settings before enabling sync. Use the integration only with data and projects you are authorized to manage.</p>

      <h2>Disconnecting</h2>
      <p>You can stop integration access by disconnecting it or uninstalling it in Vercel. Existing projects, variables and deployments may require separate cleanup. Suspend or revoke the connection if you no longer want Envi to manage a project.</p>

      <h2>Availability and support</h2>
      <p>The integration depends on Vercel availability, permissions and platform limits. Back up the configuration you rely on and verify the result of any sync or deployment before serving traffic. Vercel’s terms govern your use of Vercel. Envi handles integration support through the <a href={supportUrl}>Envi issue tracker</a>.</p>

      <h2>Privacy</h2>
      <p>See the <Link href="/privacy">Integration Privacy Policy</Link> for how Envi handles information from the connection.</p>
    </LegalPage>
  );
}
