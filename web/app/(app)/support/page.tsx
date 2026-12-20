import type { Metadata } from "next";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { DOCS_URL, GITHUB_URL } from "@/lib/site";
import styles from "../legal/legal.module.css";

export const metadata: Metadata = {
  title: "Support · Envi",
  description: "Get help with Envi Cloud, the CLI, self-hosting, and integrations.",
};

export default function SupportPage() {
  return (
    <div className="site-page">
      <SiteHeader />
      <main id="main" tabIndex={-1} className={styles.content}>
        <h1>Envi Support</h1>
        <p>Get help with Envi Cloud, the CLI, self-hosting, or an integration.</p>

        <h2>Find a guide</h2>
        <p>Browse the <a href={DOCS_URL}>Envi documentation</a> for setup instructions and examples.</p>

        <h2>Report a problem</h2>
        <p>Search existing reports or open an issue in the <a href={`${GITHUB_URL}/issues`}>Envi issue tracker</a>. Include your Envi version, what you expected, and what happened. For integration issues, include the provider, environment type, and any sync or deployment error you can share safely. Use sample data in screenshots and logs.</p>

        <h2>Get help privately</h2>
        <p>For a vulnerability, follow <a href={`${GITHUB_URL}/blob/main/SECURITY.md`}>Envi’s security reporting instructions</a>. For a sensitive account or privacy request, ask a maintainer for a private contact channel. Keep credentials, environment files, and personal information out of public issues.</p>
      </main>
      <SiteFooter />
    </div>
  );
}
