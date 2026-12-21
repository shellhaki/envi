"use client";

import { Plus } from "lucide-react";
import { Retry, Skeleton } from "../resource";
import { useCallback, useEffect, useRef, useState } from "react";
import Select from "@/components/select";
import { useNotify } from "@/components/toast";
import { api } from "@/lib/api";

import Manager, { type Mapping, type NamedItem } from "./vercel-manager";
type State = { configured: boolean; teamConfigured?: boolean; orgs: NamedItem[]; mappings: Mapping[] };

export default function VercelPanel({ outcome }: { outcome?: string }) {
  const [data, setData] = useState<State>();
  const [org, setOrg] = useState("");
  const [team, setTeam] = useState("");
  const [importError, setImportError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [confirming, setConfirming] = useState(outcome === "confirm");
  const [showConnect, setShowConnect] = useState(false);
  const [next, setNext] = useState("");
  const notify = useNotify();

  const latest = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++latest.current;
    try {
      const response = await api<State>("/integrations/vercel");
      if (!Array.isArray(response?.orgs) || !Array.isArray(response?.mappings))
        throw Error("Invalid Vercel settings.");
      if (request !== latest.current) return;
      setData(response);
      setLoadError("");
    } catch (error) {
      if (request !== latest.current) return;
      setLoadError(error instanceof Error ? error.message : "Vercel settings unavailable.");
    }
  }, []);

  useEffect(() => {
    const initial = setTimeout(() => {
      if (outcome === "confirm" || outcome === "error") {
        try {
          const draft = JSON.parse(sessionStorage.getItem("envi.vercel.form") || "null");
          if (typeof draft?.org === "string" && typeof draft.team === "string") {
            setOrg(draft.org);
            setTeam(draft.team);
          }
        } catch {
          /* Storage is optional. The server validates the actual attempt. */
        }
      }
      void refresh();
    }, 0);
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, 12_000);
    return () => {
      clearTimeout(initial);
      clearInterval(timer);
    };
  }, [refresh, outcome]);

  async function connect() {
    setBusy(true);
    try {
      const response = await fetch("/vercel/complete", { method: "POST" });
      const reply = await response.json();
      if (!response.ok) throw new Error(reply.error || "Vercel could not be connected.");
      setNext(
        typeof reply.next === "string" &&
          URL.canParse(reply.next) &&
          new URL(reply.next).origin === "https://vercel.com"
          ? reply.next
          : "",
      );
      try {
        sessionStorage.removeItem("envi.vercel.form");
      } catch {
        /* Storage unavailable. */
      }
      setImportError("");
      setTeam("");
      notify(`Imported ${reply.imported} Vercel project${reply.imported === 1 ? "" : "s"}`);
      await refresh();
    } catch (error) {
      setImportError(error instanceof Error ? error.message : "Vercel could not be connected.");
    } finally {
      setConfirming(false);
      window.history.replaceState(null, "", "/dashboard/integrations");
      setBusy(false);
    }
  }

  if (loadError) return <Retry error={loadError} retry={refresh} />;
  if (!data) return <Skeleton rows={2} />;
  if (!data.configured)
    return <p>Vercel is disabled on this instance. An administrator must configure the integration.</p>;
  const workspace = data.orgs.find((item) => item.id === org) ?? data.orgs[0];
  const links = data.mappings.filter((item) => item.org_id === workspace?.id);
  return (
    <div className="ig-vercel-panel">
      {!confirming && data.orgs.length > 1 && workspace && (
        <div className="vi-picker">
          Envi workspace
          <Select
            ariaLabel="Envi workspace"
            value={workspace.id}
            options={data.orgs.map((item) => ({ value: item.id, label: item.name }))}
            onChange={setOrg}
          />
        </div>
      )}
      {confirming ? (
        <div className="vi-line">
          <p>
            Import the projects selected in Vercel{team ? " for " + team : ""}? Sync stays off until you
            enable it.
          </p>
          <button className="button accent" disabled={busy} onClick={connect}>
            {busy ? "Importing…" : "Import selected projects"}
          </button>
        </div>
      ) : !workspace ? (
        <p>A workspace owner or administrator can connect Vercel.</p>
      ) : (
        <>
          {outcome === "error" && <p role="alert">Verification failed. Start a new connection from Envi.</p>}
          {importError && <p role="alert">{importError} Reconnect to start a fresh authorization.</p>}
          {links.length > 0 && <Manager key={workspace.id} links={links} refresh={refresh} />}
          {next && (
            <a className="button secondary" href={next}>
              Return to Vercel
            </a>
          )}
          {!links.length || showConnect || importError || outcome === "error" ? (
            <>
              <form
                method="post"
                action="/vercel/start"
                className="ig-vercel-connect"
                onSubmit={() => {
                  try {
                    sessionStorage.setItem("envi.vercel.form", JSON.stringify({ org: workspace.id, team }));
                  } catch {
                    /* Proceed even if the browser blocks storage. */
                  }
                }}
              >
                <p>
                  Choose which Vercel projects to link to {workspace.name}. You can enable sync separately for
                  each environment.
                </p>
                {!data.teamConfigured && (
                  <label className="ig-vercel-team">
                    Vercel team slug
                    <input
                      name="team"
                      value={team}
                      onChange={(event) => {
                        const input = event.target.value.trim();
                        setTeam(
                          input.match(/^(?:https:\/\/)?vercel\.com\/([a-z0-9-]+)(?:[/?#]|$)/i)?.[1] ?? input,
                        );
                      }}
                      required
                      pattern="[a-z0-9][a-z0-9\-]{0,62}"
                      maxLength={63}
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder="my-team"
                      aria-describedby="vercel-team-hint"
                    />
                    <span id="vercel-team-hint">Paste your Vercel dashboard URL or enter the team slug.</span>
                  </label>
                )}
                <input type="hidden" name="org" value={workspace.id} />
                <button className={links.length ? "button secondary" : "button accent"}>
                  {importError ? "Reconnect" : links.length ? "Connect another account" : "Connect"}
                </button>
                {links.length > 0 && showConnect && (
                  <button type="button" className="button ghost" onClick={() => setShowConnect(false)}>
                    Cancel
                  </button>
                )}
              </form>
            </>
          ) : (
            <button className="button ghost" onClick={() => setShowConnect(true)}>
              <Plus size={15} />
              Connect another team
            </button>
          )}
        </>
      )}
    </div>
  );
}
