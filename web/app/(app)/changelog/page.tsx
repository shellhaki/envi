import type { Metadata } from "next";
import { inline, longDate, SiteFooter, SiteHeader } from "@/components/site-chrome";
import { CHANGELOG } from "@/lib/changelog";

export const metadata: Metadata = {
  title: "Changelog · Envi",
  description: "What changed in Envi, by date.",
};

export default function Changelog() {
  // Newest first, whatever order entries were appended in; the sort is stable,
  // so same-date entries keep their author order.
  const entries = [...CHANGELOG].sort((a, b) => b.date.localeCompare(a.date));
  return <div className="site-page">
    <SiteHeader />

    <main id="main" tabIndex={-1} className="changelog" aria-labelledby="changelog-title">
      <div className="changelog-head">
        <h1 id="changelog-title">Changelog</h1>
        <p>Every change you&rsquo;d notice, newest first. Update the CLI with <code>envi update now</code>.</p>
      </div>

      {CHANGELOG.length === 0 && <div className="empty changelog-empty" role="status">
        <h2>No changes yet</h2>
        <p>New releases will appear here, newest first.</p>
      </div>}

      {entries.map((entry, i) => {
        const slug = entry.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        const anchor = entry.version ?? `${entry.date}-${slug}-${i}`;
        return <article className="changelog-entry" id={anchor} key={`${entry.date}-${entry.title}-${i}`}>
          <div className="changelog-meta">
            <a className="changelog-entry-link" href={`#${anchor}`} aria-label={`Permalink to “${entry.title}”, ${longDate(entry.date)}`}><time dateTime={entry.date}>{longDate(entry.date)}</time></a>
            {entry.version && <span className="badge changelog-version">{entry.version}</span>}
          </div>
          <div>
            <h2>{entry.title}</h2>
            <p>{inline(entry.summary)}</p>
            <ul>{entry.changes.map((change, j) => <li key={j}>{inline(change)}</li>)}</ul>
          </div>
        </article>;
      })}
    </main>

    <SiteFooter />
  </div>;
}
