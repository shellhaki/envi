// The app's calls into its Rust side. Tokens and HTTP stay there; this file only names the commands.
import { invoke } from "@tauri-apps/api/core";

export type Me = { ID: string; Email: string; OrganizationID: string };
export type Project = { ID: string; OrgID: string; Name: string };
export type Env = { ID: string; Name: string; Production: boolean };
export type Snapshot = { values: Record<string, string>; revision: number };
export type AuditEvent = { action: string; target_type: string; target_id: string; actor: string; created_at: string };
export type Status = { signed_in: boolean; me?: Me; api_url: string };
export type DeviceCode = { user_code: string; verification_uri: string; verification_uri_complete: string; expires_in: number };

// What a failed command rejects with. code "not_signed_in" means sign in again, "offline" means no connection.
export type EnviError = { status: number; code: string; message: string };

export function errorText(e: unknown): string {
  if (typeof e === "string") return e;
  if (e && typeof e === "object" && "message" in e) return String((e as EnviError).message);
  return "Something went wrong.";
}

export function isStale(e: unknown) {
  return !!e && typeof e === "object" && (e as EnviError).code === "stale_revision";
}

export const envi = {
  status: () => invoke<Status>("status"),
  signIn: () => invoke<DeviceCode>("sign_in"),
  signOut: () => invoke<void>("sign_out"),
  projects: async () => (await invoke<Project[] | null>("projects")) ?? [],
  environments: async (projectId: string) => (await invoke<Env[] | null>("environments", { projectId })) ?? [],
  snapshot: async (environmentId: string): Promise<Snapshot> => {
    const s = await invoke<Partial<Snapshot> | null>("snapshot", { environmentId });
    return { values: s?.values ?? {}, revision: s?.revision ?? 0 };
  },
  saveSecrets: (environmentId: string, values: Record<string, string>, expectedRevision: number) =>
    invoke<{ revision: number }>("save_secrets", { environmentId, values, expectedRevision }),
  deleteSecret: (environmentId: string, key: string) => invoke<void>("delete_secret", { environmentId, key }),
  activity: async (orgId: string) => (await invoke<AuditEvent[] | null>("activity", { orgId })) ?? [],
  approveCli: (userCode: string) => invoke<void>("approve_cli", { userCode }),
  copy: (value: string) => invoke<void>("copy_secret", { value }),
  openMain: () => invoke<void>("open_main"),
  openUrl: (url: string) => invoke<void>("open_url", { url }),
};
