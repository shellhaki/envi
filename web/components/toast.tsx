"use client";
import { useEffect, useRef, useState } from "react";
import { CircleAlert, CircleCheck, X } from "@/components/icons";

// Notices dismiss themselves. Errors stay until dismissed by hand: they
// usually carry the only copy of why something failed, and a touch reader
// cannot hover-hold one nor a keyboard reader who is not tabbing — silently
// dropping an unread error loses the reason with no way to recall it.
const LIFETIME = { notice: 4500 };
const EXIT_MS = 200;

/**
 * A small notification that rises in from the bottom, like the cookie notice
 * but lighter, and leaves on its own unless it is an error, which waits to
 * be dismissed. Hovering holds a notice so it can be read.
 * Key it by message so a new message replays the entrance.
 */
export default function Toast({ kind, message, onClose }: { kind: "notice" | "error"; message: string; onClose: () => void }) {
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
    if (held || leaving || kind === "error") return;
    const id = setTimeout(() => setLeaving(true), LIFETIME.notice);
    return () => clearTimeout(id);
  }, [held, leaving, kind]);

  const Icon = kind === "error" ? CircleAlert : CircleCheck;
  return (
    <div className={`toast ${kind}${leaving ? " leaving" : ""}`} role={kind === "error" ? "alert" : "status"}
      onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      <Icon className="toast-icon" aria-hidden="true" />
      <p>{message}</p>
      <button type="button" className="toast-close" aria-label="Dismiss" onClick={() => setLeaving(true)}><X aria-hidden="true" /></button>
    </div>
  );
}
