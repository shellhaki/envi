// These routes have empty page components. Workspace renders the view from
// usePathname, so Next's native history integration can skip the RSC request.
// Leave routes with their own server content and modified clicks to Next.
const views = new Set(["/dashboard", "/dashboard/projects", "/dashboard/secrets",
  "/dashboard/sharing", "/dashboard/activity", "/dashboard/insights"]);

export function navigateWorkspace(href: string, event: { preventDefault(): void }) {
  if (!views.has(location.pathname) || !views.has(href.split("?")[0])) return;
  event.preventDefault();
  if (location.pathname + location.search !== href) {
    window.history.pushState(null, "", href);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
}

export const projectViews = [
  { label: "Secrets", path: "/dashboard/secrets" },
  { label: "Access", path: "/dashboard/sharing" },
  { label: "Audit log", path: "/dashboard/activity" },
  { label: "Insights", path: "/dashboard/insights" },
  { label: "Agents", path: "/dashboard/agents" },
];

export function isProjectView(path: string) {
  return projectViews.some(view => view.path === path);
}

export function projectHref(path: string, project: string, environment?: string) {
  const query = new URLSearchParams({ project });
  if (environment && (path === "/dashboard/secrets" || path === "/dashboard/insights")) {
    query.set("environment", environment);
  }
  return path + "?" + query;
}
