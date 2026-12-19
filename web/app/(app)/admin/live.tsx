"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";

/*
  Keeps the operator screen current.

  Polling rather than a socket: the page is one server-rendered snapshot taken
  in a single database transaction, and re-taking it is both cheap and exactly
  what makes every number on screen agree with every other. A stream would push
  thirteen counters that each arrived at a different moment.

  It pauses while the tab is hidden. An admin screen left open on a second
  monitor overnight should not spend the night querying.
*/

const EVERY = 15_000;
const MAX_EVERY = EVERY * 4;

export default function Live({ generatedAt }: { generatedAt: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [paused, setPaused] = useState(false);
  const [ago, setAgo] = useState("just now");
  const pendingRef = useRef(false);
  const wasPausedRef = useRef(false);

  useEffect(() => {
    pendingRef.current = pending;
  }, [pending]);

  useEffect(() => {
    const onVisibility = () => setPaused(document.hidden);
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  // Refresh immediately when the tab becomes visible again, rather than
  // waiting out a full interval showing stale numbers.
  useEffect(() => {
    if (paused) {
      wasPausedRef.current = true;
      return;
    }
    if (wasPausedRef.current) {
      wasPausedRef.current = false;
      if (!pendingRef.current) start(() => router.refresh());
    }
  }, [paused, router, start]);

  useEffect(() => {
    if (paused) return;
    let delay = EVERY;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const step = () => {
      if (stopped) return;
      if (pendingRef.current) {
        // The previous refresh is still running: back off instead of stacking
        // concurrent full-page refreshes on top of each other. The delay
        // resets to EVERY as soon as a refresh has settled.
        delay = Math.min(delay * 2, MAX_EVERY);
      } else {
        delay = EVERY;
        start(() => router.refresh());
      }
      timer = setTimeout(step, delay);
    };
    timer = setTimeout(step, delay);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [paused, router, start]);

  // The label is its own timer so the age keeps counting between refreshes
  // rather than freezing at "just now" until the next one lands. It pauses
  // with the tab, like the poll itself.
  useEffect(() => {
    if (paused) return;
    const tick = () => {
      const seconds = Math.max(0, Math.round((Date.now() - new Date(generatedAt).getTime()) / 1000));
      setAgo(seconds < 10 ? "just now" : seconds < 60 ? `${seconds}s ago` : `${Math.round(seconds / 60)}m ago`);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [generatedAt, paused]);

  return (
    <div className="admin-live">
      <span className={"admin-live-dot" + (paused ? " paused" : "")} />
      <span>{paused ? "Paused" : "Live"}</span>
      <span className="admin-dim">· {ago}</span>
      <button className="button ghost" onClick={() => start(() => router.refresh())} disabled={pending}>
        <RefreshCw />{pending ? "Refreshing" : "Refresh"}
      </button>
    </div>
  );
}
