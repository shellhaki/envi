// Thin route by design: the dashboard layout mounts <Workspace>, which
// reads the pathname and renders the Insights header, stat cards, and
// Recent changes panel (loading/empty states included) for this path.
// Rendering markup here would duplicate that header and content.
export default function Page() { return null; }
