"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CircleAlert, CircleCheck, X } from "@/components/icons";

const LIFETIME = { notice: 3200, error: 7500 };
const EXIT_MS = 200;
const ToastHost = createContext<HTMLDivElement | null | undefined>(undefined);

type Notification = { id: number; message: string; kind: "notice" | "error" };
type Notify = (message: string, kind?: Notification["kind"]) => void;
const Notifications = createContext<Notify>(() => {});

export function useNotify() {
  return useContext(Notifications);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [items, setItems] = useState<Notification[]>([]);
  const sequence = useRef(0);
  const notify = useCallback<Notify>((message, kind = "notice") => {
    if (!message) return;
    const item = { id: ++sequence.current, message, kind };
    setItems((prev) => [
      ...prev.filter((n) => n.message !== message || n.kind !== kind).slice(-2),
      item,
    ]);
  }, []);

  return (
    <Notifications.Provider value={notify}>
      <ToastHost.Provider value={host}>{children}</ToastHost.Provider>
      <div ref={setHost} className="toast-stack">
        {items.map(({ id, kind, message }) => (
          <ToastMessage key={id} kind={kind} message={message}
            onClose={() => setItems((prev) => prev.filter((n) => n.id !== id))} />
        ))}
      </div>
    </Notifications.Provider>
  );
}

type Props = { kind: "notice" | "error"; message: string; onClose: () => void };

export default function Toast(props: Props) {
  const host = useContext(ToastHost);
  const message = <ToastMessage key={props.kind + props.message} {...props} />;
  if (host === undefined) return <div className="toast-stack">{message}</div>;
  return host && createPortal(message, host);
}

export function ToastMessage({ kind, message, onClose }: Props) {
  const [leaving, setLeaving] = useState(false);
  const [held, setHeld] = useState(false);
  // The parent passes a fresh closure every render; reading it through a ref
  // keeps the timers below from restarting on each of those renders.
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });

  useEffect(() => {
    if (!leaving) return;
    const id = setTimeout(() => close.current(), EXIT_MS);
    return () => clearTimeout(id);
  }, [leaving]);

  useEffect(() => {
    if (held || leaving) return;
    const id = setTimeout(() => setLeaving(true), LIFETIME[kind]);
    return () => clearTimeout(id);
  }, [held, leaving, kind]);

  const Icon = kind === "error" ? CircleAlert : CircleCheck;
  return (
    <div className={`toast ${kind}${leaving ? " leaving" : ""}`} role={kind === "error" ? "alert" : "status"}
      onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      <Icon className="toast-icon" aria-hidden="true" />
      <p>{message}</p>
      <button type="button" className="toast-close" aria-label="Dismiss" onClick={() => setLeaving(true)}><X aria-hidden="true" /></button>
    </div>
  );
}
