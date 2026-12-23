"use client";

import { useCallback, useEffect, useState, type ComponentProps } from "react";
import { UserCog } from "lucide-react";
import FormDialog from "@/components/form-dialog";
import { useConfirmation } from "@/components/confirmation";
import { ToastProvider } from "@/components/toast";
import SecretRequests from "./secret-requests";
import SecretProxy from "./secret-proxy";
import SecretMinted from "./secret-minted";
import styles from "./secret-tools.module.css";

import { sections, type Section, type Report, type Status } from "./panel-status";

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

  useEffect(() => {
    const url = new URL(location.href);
    if (url.searchParams.get("requests") !== "1") return;
    if (url.searchParams.has("environment") && url.searchParams.get("environment") !== env) return;
    if (url.searchParams.has("project") && url.searchParams.get("project") !== project) return;
    const frame = requestAnimationFrame(() => {
      url.searchParams.delete("requests");
      history.replaceState(history.state, "", url);
      select("Requests");
    });
    return () => cancelAnimationFrame(frame);
  }, [env, project]);

  async function close() {
    if (busy) return;
    if (sections.some(section => statuses[section]?.dirty) && !await ask({
      title: "Discard unsaved changes?",
      description: "Closing agent tools will clear the values and policy details you entered.",
      action: "Discard changes", tone: "danger",
    })) return;
    select(null);
    // Discard drafts and selections, but avoid restarting all four reads after a quick look.
    if (sections.some(section => statuses[section]?.resetOnClose)) reset(v => v + 1);
  }

  const props = { env, api, report };
  return <>
    <button className="button secondary" type="button" aria-haspopup="dialog"
      onClick={() => select(sections.find(section => pending(section)) ?? "Requests")}>
      <UserCog aria-hidden="true" /> Agent tools
      {!!total && <span className={styles.count}>{total} pending</span>}
    </button>
    <FormDialog open={selected !== null} className={styles.dialog} title="Agent tools" busy={busy} close={close}>
      <p className={styles.scope}>{scope}</p>
      <div role="group" aria-label="Agent tools" className={styles.tabs}>
        {sections.map(section => <button type="button" key={section} aria-pressed={selected === section}
          onClick={() => select(section)} disabled={busy}>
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
