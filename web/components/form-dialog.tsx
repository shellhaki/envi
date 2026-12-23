"use client";

import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import styles from "./confirmation.module.css";

export default function FormDialog({
  title, close, busy, children, open = true, className = "", error,
}: {
  open?: boolean;
  title: ReactNode;
  close?: () => void;
  busy: boolean;
  children: ReactNode;
  className?: string;
  error?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useLayoutEffect(() => {
    if (!open) return;
    const el = ref.current!;
    el.showModal();
    el.querySelector<HTMLElement>("[data-initial-focus]")?.focus({ preventScroll: true });
    return () => el.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      data-shortcut="ignore"
      className={styles.dialog + " " + className}
      aria-labelledby={heading}
      aria-busy={busy}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) close?.();
      }}
    >
      <div className={styles.content}>
        {close && <button type="button" className={styles.close} aria-label="Close" onClick={close} disabled={busy}>
          <X aria-hidden="true" />
        </button>}
        <h2 id={heading}>{title}</h2>
        {error && <p role="alert">{error}</p>}
        {children}
      </div>
    </dialog>
  );
}
