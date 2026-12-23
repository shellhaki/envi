"use client";
import { createContext, useContext } from "react";
import Select from "./select";

export const ProjectNavigation = createContext<{
  id?: string;
  orgId?: string;
  local?: boolean;
  options: { value: string; label: string }[];
  loading: boolean;
  error: string;
  select: (id: string) => void;
  create?: () => void;
  refresh: () => void;
} | null>(null);

export function ProjectSwitcher() {
  const scope = useContext(ProjectNavigation);
  if (!scope) return null;
  return (
    <div className="project-switch">
      {scope.error ? (
        <button className="button secondary" onClick={scope.refresh}>
          Retry projects
        </button>
      ) : (
        <Select
          ariaLabel="Switch project"
          disabled={scope.loading}
          value={scope.id}
          placeholder={scope.loading ? "Loading…" : "Select a project"}
          options={
            scope.create ? [...scope.options, { label: "+ New project", value: "new" }] : scope.options
          }
          onChange={(id) => {
            if (id !== "new") return scope.select(id);
            scope.create?.();
          }}
        />
      )}
    </div>
  );
}
