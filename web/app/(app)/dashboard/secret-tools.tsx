"use client";

import { useCallback, useEffect, useState, type ComponentProps } from "react";
import FormDialog from "@/components/form-dialog";
import { useConfirmation } from "@/components/confirmation";
import { ToastProvider } from "@/components/toast";
import SecretRequests from "./secret-requests";
import SecretProxy from "./secret-proxy";
import SecretMinted from "./secret-minted";
import styles from "./secret-tools.module.css";

import { sections, type Section, type Report, type Status } from "./panel-status";

const params: Record<Section, string> = { "Requests": "requests", "Secret proxy": "proxy", "Minted credentials": "minted" };

type Props = Omit<ComponentProps<typeof SecretRequests>, "report"> & { scope: string; project: string };

export default function SecretTools({ scope, project, env, api, revision, reload }: Props) {
  const ask = useConfirmation();
  const [selected, select] = useState<Section | null>(null);
  const [version, reset] = useState(0);
  const [statuses, setStatuses] = useState<Partial<Record<Section, Status>>>({});
  const report = useCallback<Report>((section, status) => {
    setStatuses(current => ({ ...current, [section]: status }));
  }, []);
  const pending = (section: Section) => statuses[section]?.count ?? 0;
  const total = sections.reduce((sum, section) => sum + pending(section), 0);
  const busy = sections.some(section => statuses[section]?.busy);

  // The open section lives in the URL, so a link or a refresh returns to it.
  const show = useCallback((section: Section | null) => {
    const url = new URL(location.href);
    if (section) url.searchParams.set("tools", params[section]);
    else url.searchParams.delete("tools");
    history.replaceState(history.state, "", url);
    select(section);
  }, []);
  useEffect(() => {
    const query = new URLSearchParams(location.search);
    const section = sections.find(name => params[name] === query.get("tools"));
    if (!section) return;
    if (query.has("environment") && query.get("environment") !== env) return;
    if (query.has("project") && query.get("project") !== project) return;
    const frame = requestAnimationFrame(() => select(section));
    return () => cancelAnimationFrame(frame);
  }, [env, project]);

  async function close() {
    if (busy) return;
    if (sections.some(section => statuses[section]?.dirty) && !await ask({
      title: "Discard unsaved changes?",
      description: "Closing agent tools will clear the values and policy details you entered.",
      action: "Discard changes", tone: "danger",
    })) return;
    show(null);
    // Discard drafts and selections, but avoid restarting all four reads after a quick look.
    if (sections.some(section => statuses[section]?.resetOnClose)) reset(v => v + 1);
  }

  const props = { env, api, report };
  return <>
    <button className="button secondary" type="button" aria-haspopup="dialog" aria-label={total ? `Agent tools, ${total} pending` : undefined}
      onClick={() => show(sections.find(section => pending(section)) ?? "Requests")}>
      Agent tools
      {!!total && <span className={styles.count}>{total}</span>}
    </button>
    <FormDialog open={selected !== null} className={styles.dialog} title="Agent tools" busy={busy} close={close}>
      <p className={styles.scope}>{scope}</p>
      <div role="group" aria-label="Agent tools" className={styles.tabs}>
        {sections.map(section => <button type="button" key={section} aria-pressed={selected === section}
          onClick={() => show(section)} disabled={busy}>
          {section}{!!pending(section) && <span className={styles.count}>{pending(section)}</span>}
        </button>)}
      </div>
      <ToastProvider key={version}>
        <div className={styles.body} hidden={selected !== "Requests"}>
          <SecretRequests {...props} revision={revision} reload={reload} />
        </div>
        <div className={styles.body} hidden={selected !== "Secret proxy"}>
          <SecretProxy {...props} />
        </div>
        <div className={styles.body} hidden={selected !== "Minted credentials"}>
          <SecretMinted {...props} />
        </div>
      </ToastProvider>
    </FormDialog>
  </>;
}
