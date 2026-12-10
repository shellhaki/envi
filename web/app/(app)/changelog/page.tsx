import type { Metadata } from "next";
import { inline, longDate, SiteFooter, SiteHeader } from "@/components/site-chrome";
import { CHANGELOG } from "@/lib/changelog";

export const metadata: Metadata = {
  title: "Changelog · Envi",
  description: "What changed in Envi, by date.",
};

export default function Changelog() {
  return <div className="site-page">
    <SiteHeader />

    <main className="changelog">
      <div className="changelog-head">
        <span className="kicker">Changelog</span>
        <h1>What&rsquo;s new in Envi</h1>
        <p>Every change you&rsquo;d notice, newest first. Update the CLI with <code>envi update now</code>.</p>
      </div>

      {CHANGELOG.map((entry) => <article className="changelog-entry" id={entry.version ?? entry.date} key={entry.date + entry.title}>
        <aside>
          <a href={`#${entry.version ?? entry.date}`}><time dateTime={entry.date}>{longDate(entry.date)}</time></a>
          {entry.version && <span className="badge">{entry.version}</span>}
        </aside>
        <div>
          <h2>{entry.title}</h2>
          <p>{inline(entry.summary)}</p>
          <ul>{entry.changes.map((change) => <li key={change}>{inline(change)}</li>)}</ul>
        </div>
      </article>)}
    </main>

    <SiteFooter />
  </div>;
}
