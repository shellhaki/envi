import type { ReactNode } from "react";
import styles from "./approval-card.module.css";

export type Decision = "once" | "always" | "deny";

// One agent request waiting for a person. Every approval in the dashboard uses this card.
export default function ApprovalCard({ label, title, production, reason, facts, allow = "Allow once", always = true, disabled, working, decide }: {
  label: string;
  title: ReactNode;
  production?: boolean;
  reason: string;
  facts: [name: string, value: string | undefined][];
  allow?: string;
  always?: boolean;
  disabled: boolean;
  working?: boolean;
  decide: (decision: Decision) => void;
}) {
  return (
    <article className={styles.card} aria-label={label}>
      <div className={styles.head}>
        <h3>{title}</h3>
        {production && <span className="badge prod">Production</span>}
      </div>
      <p>{reason}</p>
      <dl>
        {facts.map(([name, value]) => value && <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
      </dl>
      <div className={styles.actions}>
        <button type="button" className="button secondary" disabled={disabled} onClick={() => decide("once")}>
          {working ? "Working…" : allow}
        </button>
        {always && <button type="button" className="button ghost" disabled={disabled} onClick={() => decide("always")}>Always allow</button>}
        <button type="button" className="button ghost danger-text" disabled={disabled} onClick={() => decide("deny")}>Deny</button>
      </div>
    </article>
  );
}
