"use client";

import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { CircleAlert, ShieldCheck, X } from "./icons";
import styles from "./confirmation.module.css";

type Question = {
  title: string;
  description: string;
  action: string;
  tone?: "danger" | "warning" | "normal";
};
type Ask = (question: Question) => Promise<boolean>;
const Confirmation = createContext<Ask | null>(null);

export function useConfirmation() {
  const ask = useContext(Confirmation);
  if (!ask) throw new Error("ConfirmationProvider is missing");
  return ask;
}

export function ConfirmationProvider({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [question, setQuestion] = useState<Question | null>(null);
  const pending = useRef<((accepted: boolean) => void) | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const ask = useCallback<Ask>((next) => new Promise((resolve) => {
    if (pending.current) return resolve(false);
    pending.current = resolve;
    setQuestion(next);
  }), []);

  const finish = useCallback((accepted: boolean) => {
    const resolve = pending.current;
    if (!resolve) return;
    pending.current = null;
    dialog.current?.close();
    setQuestion(null);
    resolve(accepted);
  }, []);

  // Navigation, including browser Back, must never confirm a stale action.
  useLayoutEffect(() => () => finish(false), [path, finish]);
  useLayoutEffect(() => {
    if (question) dialog.current?.showModal();
  }, [question]);

  const Icon = question?.tone === "normal" ? ShieldCheck : CircleAlert;
  return (
    <Confirmation.Provider value={ask}>
      {children}
      {question && (
        <dialog ref={dialog} className={styles.dialog} data-tone={question.tone ?? "danger"}
          aria-labelledby="confirmation-title" aria-describedby="confirmation-description"
          onCancel={(e) => { e.preventDefault(); finish(false); }}
          onKeyDown={(e) => e.stopPropagation()}
          onClick={(e) => { if (e.target === e.currentTarget) finish(false); }}>
          <div className={styles.content}>
            <div className={styles.mark}><Icon /></div>
            <h2 id="confirmation-title">{question.title}</h2>
            <p id="confirmation-description">{question.description}</p>
            <div className={styles.actions}>
              <button type="button" className="button secondary" onClick={() => finish(false)}>Cancel</button>
              <button type="button" className={question.tone === "normal" ? "button primary" : question.tone === "warning" ? "button accent" : "button danger"}
                onClick={() => finish(true)}>{question.action}</button>
            </div>
            <button type="button" className={styles.close} aria-label="Close dialog" onClick={() => finish(false)}><X /></button>
          </div>
        </dialog>
      )}
    </Confirmation.Provider>
  );
}
