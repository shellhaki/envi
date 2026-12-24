"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bell } from "lucide-react";
import { api } from "@/lib/api";
import styles from "./notifications.module.css";

type Notice = {
  id: string; kind: string; title: string; body: string;
  project_id?: string; environment_id?: string; project?: string;
  environment?: string; read_at?: string; created_at: string;
};

// The bell beside the profile: agent secret requests and command approvals
// land here, so nobody has to navigate into a project to find them. New
// unread items also raise a browser notification when push is on.
export default function Notifications() {
  const [push, setPush] = useState(true);
  const [items, setItems] = useState<Notice[]>([]);
  const [open, setOpen] = useState(false);
  const seen = useRef<Set<string> | null>(null);
  const unread = items.filter((n) => !n.read_at).length;

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const data = await api<{ notifications: Notice[]; push?: boolean }>("/me/notifications");
        setPush(data.push !== false);
        if (!active) return;
        const list = data.notifications ?? [];
        if (seen.current && push && "Notification" in window && Notification.permission === "granted") {
          for (const n of list)
            if (!n.read_at && !seen.current.has(n.id))
              new Notification(n.title, { body: n.body, tag: "envi-" + n.id });
        }
        seen.current = new Set(list.map((n) => n.id));
        setItems(list);
      } catch { /* bell stays quiet when the API is unreachable */ }
    };
    void load();
    const timer = setInterval(() => { if (!document.hidden) void load(); }, 20000);
    return () => { active = false; clearInterval(timer); };
  }, [push]);

useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (next && unread) {
      setItems((list) => list.map((n) => ({ ...n, read_at: n.read_at ?? new Date().toISOString() })));
      await api("/me/notifications/read", { method: "POST", body: "{}" }).catch(() => 0);
    }
    if (next && push && "Notification" in window && Notification.permission === "default")
      void Notification.requestPermission().catch(() => 0);
  }

  return (
    <div className={styles.wrap}>
      <button type="button" className={"icon-btn " + styles.bell} aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        aria-haspopup="true" aria-expanded={open} onClick={() => void toggle()}>
        <Bell aria-hidden="true" />
        {!!unread && <span className={styles.badge}>{unread > 9 ? "9+" : unread}</span>}
      </button>
      {open && (
        <div className={styles.panel} aria-label="Notifications">
          <div className={styles.head}><strong>Notifications</strong></div>
          {!items.length && <p className={styles.empty}>Nothing yet. Agent requests will show up here.</p>}
          {items.map((n) => (
            <Link key={n.id} className={styles.item} href={n.project_id ? `/dashboard/agents?scope=project&project=${n.project_id}` : "/dashboard/agents?scope=workspace"}
              onClick={() => setOpen(false)}>
              <strong>{n.title}</strong>
              {n.body && <span>{n.body}</span>}
              {(n.project || n.environment) && <small>{[n.project, n.environment].filter(Boolean).join(" / ")}</small>}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
