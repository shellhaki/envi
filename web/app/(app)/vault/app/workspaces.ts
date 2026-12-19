export const workspaces = [
  { id: "personal", name: "My Vault", type: "Personal", initials: "MV" },
  { id: "business", name: "Business", type: "Business", initials: "B" },
  { id: "agency", name: "My agency", type: "Agency", initials: "A" },
] as const;

export type Workspace = (typeof workspaces)[number];

export function workspaceFor(id?: string) {
  return workspaces.find(workspace => workspace.id === id) ?? workspaces[2];
}

export function workspaceHref(workspace: Workspace, page?: "home" | "clients" | "activity", client?: string, website?: string) {
  const params = new URLSearchParams({ workspace: workspace.id });
  if (page) params.set("view", page);
  if (page === "clients" && client) params.set("client", client);
  if (page === "clients" && website) params.set("website", website);
  return "?" + params.toString();
}
