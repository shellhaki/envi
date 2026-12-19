import { useEffect, useState } from "react";
import { api } from "@/lib/api";

export const companiesUrl = "/vault/business/companies";

export function businessHref(company?: string, vault?: string, section?: string) {
  const params = new URLSearchParams({ workspace: "business" });
  if (company) params.set("company", company);
  if (vault) params.set("vault", vault);
  if (section) params.set("section", section);
  return "?" + params.toString();
}

export type Company = { id: string; name: string; owner: boolean };
export type Person = { id: string; email: string };
export type Group = { id: string; name: string; members: string[] };
export type Capabilities = { id: string; name: string; view: boolean; edit: boolean; manage: boolean };
export type EmployeeInvite = { id: string; email: string; sent_at: string | null; expires_at: string };
export type CompanyDetail = Company & { people: Person[]; groups: Group[]; vaults: Capabilities[]; invitations: EmployeeInvite[] };
export type Permission = "view" | "edit" | "manage";
export const permissions = { view: "View", edit: "Edit", manage: "Manage access" } as const;
export type VaultDetail = Capabilities & {
  grants: { id: string; group_id: string | null; user_id: string | null; permission: Permission; principal: string }[];
  items: { id: string; key: string; title: string; kind: "note" | "login" }[];
  catalog: { key: string; title: string; kind: "note" | "login" }[];
};
export type Item = { title: string; note: string } & ({ kind: "note" } | { kind: "login"; username: string; website: string });

export function useBusinessData<T>(path: string) {
  const [revision, bump] = useState(0);
  const [data, setData] = useState<T>();
  const [error, setError] = useState<{ message: string; signedOut: boolean }>();
  useEffect(() => {
    const controller = new AbortController();
    api<T>(path, { signal: controller.signal, cache: "no-store" })
      .then(data => { if (!controller.signal.aborted) { setData(data); setError(undefined); } })
      .catch((error: Error & { status?: number }) => {
        if (!controller.signal.aborted) {
          setData(undefined);
          setError({ signedOut: error.status === 401, message: error.status === 401 ? "Sign in to open Business." : "This company or vault is unavailable." });
        }
      });
    return () => controller.abort();
  }, [path, revision]);
  return { data, error, reload: () => bump(n => n + 1) };
}
