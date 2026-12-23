import Link from "next/link";
import NavIndicator from "@/components/nav-indicator";
import { navigateWorkspace } from "@/lib/workspace-navigation";

const TABS = [
  { path: "/dashboard/secrets", label: "Secrets" },
  { path: "/dashboard/rotation", label: "Rotation" },
  { path: "/dashboard/sharing", label: "Access" },
  { path: "/dashboard/activity", label: "Audit log" },
  { path: "/dashboard/insights", label: "Insights" },
  { path: "/dashboard/settings", label: "Settings" },
  { path: "/dashboard/agents", label: "Agents" },
];

// The tabs inside one project, shared by the workspace pages and the project's Agents page.
export default function ProjectTabs({ project, path }: { project: string; path: string }) {
  return (
    <nav className="project-tabs" aria-label="Project sections">
      <NavIndicator />
      {TABS.map((tab) => {
        const agents = tab.path === "/dashboard/agents";
        const href = `${tab.path}?${agents ? "scope=project&" : ""}project=${project}`;
        const active = path === tab.path;
        return (
          <Link key={tab.path} href={href} className={active ? "active" : undefined} aria-current={active ? "page" : undefined}
            onNavigate={agents ? undefined : (event) => navigateWorkspace(href, event)}>
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
