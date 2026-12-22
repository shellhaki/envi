// These routes have empty page components. Workspace renders the view from
// usePathname, so Next's native history integration can skip the RSC request.
// Leave routes with their own server content and modified clicks to Next.
const views = new Set(["/dashboard", "/dashboard/projects", "/dashboard/secrets",
  "/dashboard/rotation", "/dashboard/sharing", "/dashboard/activity", "/dashboard/insights"]);

export function navigateWorkspace(href: string, event: { preventDefault(): void }) {
  if (!views.has(location.pathname) || !views.has(href.split("?")[0])) return;
  event.preventDefault();
  if (location.pathname + location.search !== href) {
    window.history.pushState(null, "", href);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
}
