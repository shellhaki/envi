// The window's shared state: who is signed in, what this server offers, the chosen project and
// environment with its secrets, the current page, and requests from the menu bar.
import { createContext, MutableRefObject, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { envi, errorCode, errorText, Instance, Me, Snapshot, Who } from "./lib/envi";
import { useChanged, useSelection } from "./shared";
import { useToast } from "./ui";

export type Page = "overview" | "secrets" | "compare" | "sharing" | "tokens" | "activity" | "settings" | "billing" | "users" | "admin";

// Something the menu bar or the command menu asked a page to do ("new-secret", "import", ...).
// n changes every time, so asking twice works.
export type Intent = { name: string; n: number };

type App = ReturnType<typeof useSelection> & {
  me: Me;
  apiUrl: string;
  instance: Instance | null;
  who: Who | null;
  selfHosted: boolean;
  isAdmin: boolean;
  canCreateProject: boolean;
  ownsProject: boolean;
  snap: Snapshot | null;
  reloadSnap: () => Promise<void>;
  page: Page;
  go: (p: Page) => void;
  intent: Intent;
  handled: MutableRefObject<Set<number>>;
  ask: (name: string) => void;
  fail: (e: unknown) => void;
  notify: (text: string, action?: { label: string; run: () => void }) => void;
  signedOut: () => void;
};

const Context = createContext<App | null>(null);
export const useApp = () => useContext(Context)!;

export function AppProvider({ me, apiUrl, signedOut, children }: { me: Me; apiUrl: string; signedOut: () => void; children: ReactNode }) {
  const toast = useToast();

  // Any call can find the session gone; then the window goes back to sign-in.
  const fail = useCallback((e: unknown) => {
    if (errorCode(e) === "not_signed_in") signedOut();
    else toast(errorText(e), { error: true });
  }, [signedOut, toast]);
  const notify = useCallback((text: string, action?: { label: string; run: () => void }) => toast(text, { action }), [toast]);

  const sel = useSelection(true, fail);
  const [instance, setInstance] = useState<Instance | null>(null);
  const [who, setWho] = useState<Who | null>(null);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [page, setPage] = useState<Page>(() => (localStorage.getItem("envi.page") as Page) || "secrets");
  const [intent, setIntent] = useState<Intent>({ name: "", n: 0 });
  const handled = useRef(new Set<number>());

  useEffect(() => {
    envi.instance().then(setInstance).catch(() => setInstance({ mode: "hosted", sign_in: "email", billing: false }));
    // Operators get the admin page; everyone else gets a 404 here.
    envi.whoami().then(setWho).catch(() => setWho(null));
  }, []);

  const envId = sel.env?.ID;
  const reloadSnap = useCallback(async () => {
    if (!envId) { setSnap(null); return; }
    try { setSnap(await envi.snapshot(envId)); } catch (e) { fail(e); }
  }, [envId, fail]);
  useEffect(() => { setSnap(null); reloadSnap(); }, [reloadSnap]);
  useChanged(reloadSnap);

  const go = useCallback((p: Page) => { setPage(p); localStorage.setItem("envi.page", p); }, []);
  const ask = useCallback((name: string) => setIntent((i) => ({ name, n: i.n + 1 })), []);

  const selfHosted = instance?.sign_in === "password";
  const isAdmin = me.Role === "admin";
  const value = useMemo<App>(() => ({
    ...sel, me, apiUrl, instance, who, selfHosted, isAdmin,
    canCreateProject: !selfHosted || isAdmin,
    ownsProject: !!sel.project && sel.project.OrgID === me.OrganizationID,
    snap, reloadSnap, page, go, intent, handled, ask, fail, notify, signedOut,
  }), [sel, me, apiUrl, instance, who, selfHosted, isAdmin, snap, reloadSnap, page, go, intent, handled, ask, fail, notify, signedOut]);

  return <Context.Provider value={value}>{children}</Context.Provider>;
}

// Runs fn when the given intent arrives, once per request, even if the page mounts after it was asked.
export function useIntent(name: string | string[], fn: (name: string) => void) {
  const { intent, handled } = useApp();
  const names = Array.isArray(name) ? name : [name];
  useEffect(() => {
    if (!intent.n || handled.current.has(intent.n) || !names.includes(intent.name)) return;
    handled.current.add(intent.n);
    fn(intent.name);
    // Only a new request should run it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intent.n]);
}
