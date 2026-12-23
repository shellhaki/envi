import { Search } from "lucide-react";
import { useState, type ReactNode } from "react";

// Keep filtering local to each directory and search only the displayed metadata.
export default function PeopleSearch<T>({ rows, fields, children }: {
  rows: T[];
  fields: (row: T) => string[];
  children: (filtered: T[]) => ReactNode;
}) {
  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();
  const results = term ? rows.filter(row => fields(row).some(value => value.toLowerCase().includes(term))) : rows;
  // A short directory needs no search.
  if (rows.length < 6 && !term) return children(rows);
  return <>
    <div className="panel-head people-tools">
      <label className="panel-search">
        <Search aria-hidden="true" />
        <input type="search" aria-label="Search people" placeholder="Search people" value={query}
          onChange={event => setQuery(event.target.value)} />
      </label>
      <span className="sr-only" role="status">{term && `${results.length} matching`}</span>
    </div>
    {results.length ? children(results) : (
      <div className="empty">
        <strong>No matching people</strong>
        <button className="button secondary" type="button" onClick={() => setQuery("")}>Clear search</button>
      </div>
    )}
  </>;
}
