// The app's calls into its Rust side. Tokens and HTTP stay there; `call` sends any API request with
// the session, and Rust refuses the routes that hand out tokens.
import { invoke } from "@tauri-apps/api/core";

export type Me = { ID: string; Email: string; OrganizationID: string; Role?: string };
export type Instance = { mode: string; sign_in: "email" | "password"; billing: boolean };
export type Project = { ID: string; OrgID: string; Name: string };
export type Env = { ID: string; Name: string; Production: boolean };
export type Snapshot = { values: Record<string, string>; revision: number };
export type AuditEvent = { action: string; target_type: string; target_id: string; actor: string; created_at: string };
export type Status = { signed_in: boolean; me?: Me; api_url: string };
export type DeviceCode = { user_code: string; verification_uri: string; verification_uri_complete: string; expires_in: number };
export type AccessRequest = { id: string; project_id: string; project_name: string; environment_id: string; environment_name: string; email: string; created_at: string };
export type Collaborator = { id: string; email: string; permission: string; environment_id?: string; status: "active" | "pending"; expires_at?: string };
export type ApiKey = { id: string; name: string; permission: string; secret?: string; expires_at: string | null; last_used_at: string | null; created_at: string };
export type ServiceToken = { ID: string; Value: string; Permission: string; ExpiresAt: string | null };
export type Grant = { id: string; project_id: string; project_name: string; environment_id: string; environment_name: string; permission: string };
export type Member = { id: string; email: string; role: "admin" | "contributor"; grants: Grant[] };
export type Operator = { id: string; email: string; name: string; role: string; from_env: boolean };
export type Who = { role: string; announce: boolean; manage: boolean };

// What a failed command rejects with. code "not_signed_in" means sign in again, "offline" means no connection.
export type EnviError = { status: number; code: string; message: string };

export function errorText(e: unknown): string {
  if (typeof e === "string") return e;
  if (e && typeof e === "object" && "message" in e) return String((e as EnviError).message);
  return "Something went wrong.";
}

export const errorCode = (e: unknown) => (e && typeof e === "object" ? (e as EnviError).code : "") ?? "";
export const isStale = (e: unknown) => errorCode(e) === "stale_revision";

export function call<T>(method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", path: string, body?: unknown) {
  return invoke<T>("request", { method, path, body: body ?? null });
}

// Whether a background check is running and whether the API answered last time. Both windows show it.
export type SyncState = { checking: boolean; online: boolean; live?: boolean };
export const syncState = () => invoke<SyncState>("sync_state");
// Asks the app to check what the window showed lately against the API.
export const recheck = () => invoke<void>("recheck");
// Tells the app which project's changes to hear about as they happen.
export const watchProject = (project: string | null) => invoke<void>("watch_project", { project });

const list = async <T,>(path: string) => (await call<T[] | null>("GET", path)) ?? [];

// One path segment: ids pass through, secret names are percent-encoded.
export const seg = (s: string) => encodeURIComponent(s);

export const envi = {
  status: () => invoke<Status>("status"),
  signIn: () => invoke<DeviceCode>("sign_in"),
  signOut: () => invoke<void>("sign_out"),
  copy: (value: string) => invoke<void>("copy_secret", { value }),
  openMain: (page?: string) => invoke<void>("open_main", { page: page ?? null }),
  openUrl: (url: string) => invoke<void>("open_url", { url }),

  instance: () => call<Instance>("GET", "/instance"),
  whoami: () => call<Who>("GET", "/admin/whoami"),

  projects: () => list<Project>("/projects"),
  createProject: (orgId: string, name: string) => call<Project>("POST", "/projects", { org_id: orgId, name }),
  deleteProject: (id: string) => call<void>("DELETE", `/projects/${seg(id)}`),

  environments: (projectId: string) => list<Env>(`/projects/${seg(projectId)}/environments`),
  createEnvironment: (projectId: string, name: string, production: boolean) =>
    call<Env>("POST", `/projects/${seg(projectId)}/environments`, { name, is_production: production }),
  updateEnvironment: (id: string, name: string, production: boolean) => call<Env>("PATCH", `/environments/${seg(id)}`, { name, is_production: production }),
  deleteEnvironment: (id: string) => call<void>("DELETE", `/environments/${seg(id)}`),

  snapshot: async (environmentId: string): Promise<Snapshot> => {
    const s = await call<Partial<Snapshot> | null>("GET", `/environments/${seg(environmentId)}/secrets/snapshot`);
    return { values: s?.values ?? {}, revision: s?.revision ?? 0 };
  },
  saveSecrets: (environmentId: string, values: Record<string, string>, expectedRevision: number) =>
    call<{ revision: number }>("PUT", `/environments/${seg(environmentId)}/secrets/snapshot`, { values, expected_revision: expectedRevision }),
  setSecrets: (environmentId: string, values: Record<string, string>) => call<void>("PUT", `/environments/${seg(environmentId)}/secrets`, values),
  deleteSecret: (environmentId: string, key: string) => call<void>("DELETE", `/environments/${seg(environmentId)}/secrets/${seg(key)}`),

  activity: (orgId: string) => list<AuditEvent>(`/orgs/${seg(orgId)}/audit-events`),

  accessRequests: () => list<AccessRequest>("/access-requests"),
  approveAccess: (id: string, permission: string) => call<void>("POST", `/access-requests/${seg(id)}/approve`, { permission }),
  denyAccess: (id: string) => call<void>("POST", `/access-requests/${seg(id)}/deny`, {}),
  collaborators: (projectId: string) => list<Collaborator>(`/projects/${seg(projectId)}/collaborators`),
  invite: (projectId: string, email: string, environmentId: string, permission: string) =>
    call<void>("POST", `/projects/${seg(projectId)}/invitations`, { email, environment_id: environmentId, permission }),
  cancelInvitation: (projectId: string, id: string) => call<void>("DELETE", `/projects/${seg(projectId)}/invitations/${seg(id)}`),
  removeCollaborator: (projectId: string, id: string) => call<void>("DELETE", `/projects/${seg(projectId)}/collaborators/${seg(id)}`),
  grant: (projectId: string, userId: string, permission: string, environmentId: string) =>
    call<Grant>("POST", `/projects/${seg(projectId)}/collaborators`, { user_id: userId, permission, environment_id: environmentId }),

  createServiceToken: (projectId: string, environmentId: string, name: string, permission: string, ttlSeconds: number) =>
    call<ServiceToken>("POST", `/projects/${seg(projectId)}/environments/${seg(environmentId)}/service-tokens`, { name, permission, ttl_seconds: ttlSeconds }),
  revokeServiceToken: (token: string) => invoke<void>("revoke_service_token", { token }),

  apiKeys: () => list<ApiKey>("/me/api-keys"),
  createApiKey: (name: string, permission: string, ttlSeconds: number) => call<ApiKey>("POST", "/me/api-keys", { name, permission, ttl_seconds: ttlSeconds }),
  revokeApiKey: (id: string) => call<void>("DELETE", `/me/api-keys/${seg(id)}`),
  changePassword: (current: string, next: string) => call<void>("POST", "/me/password", { current_password: current, new_password: next }),
  approveCli: (userCode: string) => call<void>("POST", "/auth/device/approve", { user_code: userCode.trim().toUpperCase() }),

  members: () => list<Member>("/instance/users"),
  addMember: (email: string) => call<{ id: string; email: string; password: string }>("POST", "/instance/users", { email }),
  resetPassword: (id: string) => call<{ email: string; password: string }>("POST", `/instance/users/${seg(id)}/password`),
  removeMember: (id: string) => call<void>("DELETE", `/instance/users/${seg(id)}`),
};
