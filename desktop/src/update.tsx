// Keeps the app up to date: checks when it starts and every 6 hours, downloads a new version quietly, then
// offers a restart. Nothing installs without the person choosing to restart.
import { relaunch } from "@tauri-apps/plugin-process";
import { check, Update } from "@tauri-apps/plugin-updater";
import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { errorText } from "./lib/envi";

const CHECK_EVERY = 6 * 60 * 60 * 1000;

export type UpdateState = { ready: string; busy: boolean };

export function useUpdates(notify: (text: string, error?: boolean) => void) {
  const [ready, setReady] = useState("");
  const [busy, setBusy] = useState(false);
  const downloaded = useRef<Update | null>(null);
  const running = useRef(false);

  // quiet: a timed check says nothing unless there is an update; one asked for from the menu always answers.
  const look = useCallback(async (quiet: boolean) => {
    if (running.current || downloaded.current) {
      if (!quiet && downloaded.current) notify(`Envi ${downloaded.current.version} is ready. Restart to update.`);
      return;
    }
    running.current = true;
    try {
      const update = await check();
      if (!update) { if (!quiet) notify("Envi is up to date."); return; }
      if (!quiet) notify(`Downloading Envi ${update.version}…`);
      await update.download();
      downloaded.current = update;
      setReady(update.version);
    } catch (e) {
      if (!quiet) notify(`Couldn't check for updates: ${errorText(e)}`, true);
    } finally {
      running.current = false;
    }
  }, [notify]);

  useEffect(() => {
    look(true);
    const timer = setInterval(() => look(true), CHECK_EVERY);
    return () => clearInterval(timer);
  }, [look]);

  const restart = useCallback(async () => {
    if (!downloaded.current) return;
    setBusy(true);
    try {
      await downloaded.current.install();
      await relaunch();
    } catch (e) {
      notify(`The update didn't install: ${errorText(e)}`, true);
      setBusy(false);
    }
  }, [notify]);

  return { ready, busy, look, restart };
}

// Shown in the sidebar once a new version is downloaded.
export function UpdateReady({ version, busy, restart }: { version: string; busy: boolean; restart: () => void }) {
  if (!version) return null;
  return (
    <button className="update-ready" onClick={restart} disabled={busy} title="Installs the new version and reopens Envi">
      {busy ? <span className="spinner" /> : <RefreshCw />}
      <span className="grow">Envi {version} is ready</span>
      <span className="update-action">Restart</span>
    </button>
  );
}
