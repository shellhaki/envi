import type { ReactNode } from "react";
import Link from "next/link";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import styles from "./legal.module.css";

export const supportUrl = "https://github.com/shellhaki/envi/issues";

export default function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="site-page">
      <SiteHeader />
      <main id="main" tabIndex={-1} className={styles.content}>
        <nav aria-label="Integration policies">
          <Link href="/eula">End User License Agreement</Link>
          <Link href="/privacy">Privacy Policy</Link>
        </nav>
        <h1>{title}</h1>
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}
