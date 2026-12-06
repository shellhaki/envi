// Small interface pieces used across the app: the mark, sheets, toasts, fields, menus and empty states.
import { Check, Copy, MoreHorizontal } from "lucide-react";
import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { envi } from "./lib/envi";

export function Mark({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 256 256" aria-hidden="true" className="mark">
      <defs>
        <linearGradient id="mark-ember" x1="22" y1="0" x2="234" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FF5A1F" /><stop offset=".55" stopColor="#FF9B3D" /><stop offset="1" stopColor="#FFC07A" />
        </linearGradient>
      </defs>
      <rect x="22" y="54.6" width="212" height="58" rx="29" fill="currentColor" />
      {[51.4, 128, 204.6].map((cx) => <circle key={cx} cx={cx} cy="168" r="29.4" fill="url(#mark-ember)" />)}
    </svg>
  );
}

/* ---------- Toasts ---------- */

type Toast = { id: number; text: string; error?: boolean; action?: { label: string; run: () => void } };
type ToastOptions = { error?: boolean; action?: { label: string; run: () => void } };
const ToastContext = createContext<(text: string, options?: ToastOptions) => void>(() => {});
export const useToast = () => useContext(ToastContext);

// Toasts rise from the bottom. Errors stay longer, and one with an action (Undo) stays long enough to use it.
export function Toasts({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(0);
  const show = useCallback((text: string, options: ToastOptions = {}) => {
    const id = ++next.current;
    setToasts((t) => [...t.slice(-2), { id, text, ...options }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), options.action ? 7000 : options.error ? 6000 : 2800);
  }, []);
  const dismiss = (id: number) => setToasts((t) => t.filter((x) => x.id !== id));
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={"toast" + (t.error ? " error" : "")} role={t.error ? "alert" : "status"}>
            <span>{t.text}</span>
            {t.action && <button className="toast-action" onClick={() => { t.action!.run(); dismiss(t.id); }}>{t.action.label}</button>}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

/* ---------- Sheets ---------- */

const LEAVE_MS = 220;

// A dialog that slides in from the right. Closing slides it out first. Nothing closes while busy, and a
// sheet holding unsaved input asks before throwing it away. footer gets done(), which closes without asking.
export function Sheet({ title, sub, onClose, busy = false, dirty = false, children, footer, onSubmit }: {
  title: string; sub?: ReactNode; onClose: () => void; busy?: boolean; dirty?: boolean; children: ReactNode;
  footer: (done: () => void, cancel: () => void) => ReactNode; onSubmit?: (done: () => void) => void;
}) {
  const [leaving, setLeaving] = useState(false);
  const [asking, setAsking] = useState(false);
  const done = useCallback(() => {
    if (leaving) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return onClose();
    setLeaving(true);
    setTimeout(onClose, LEAVE_MS);
  }, [leaving, onClose]);
  const cancel = useCallback(() => {
    if (busy || leaving) return;
    if (dirty && !asking) return setAsking(true);
    done();
  }, [busy, leaving, dirty, asking, done]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); asking ? setAsking(false) : cancel(); } };
    addEventListener("keydown", onKey, true);
    return () => removeEventListener("keydown", onKey, true);
  }, [cancel, asking]);
  return (
    <div className={"sheet-backdrop" + (leaving ? " leaving" : "")} onMouseDown={cancel}>
      <form className="sheet" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.stopPropagation()}
        onSubmit={(e) => { e.preventDefault(); if (!busy) onSubmit?.(done); }}>
        <div className="sheet-head"><h2>{title}</h2>{sub && <p>{sub}</p>}</div>
        <div className="sheet-body">{children}</div>
        <div className="sheet-foot">
          {asking ? <>
            <span className="muted grow">Discard what you typed?</span>
            <button type="button" className="button secondary" onClick={() => setAsking(false)}>Keep editing</button>
            <button type="button" className="button danger" onClick={done}>Discard</button>
          </> : footer(done, cancel)}
        </div>
      </form>
    </div>
  );
}

// The usual footer: Cancel, then the main button that submits the sheet.
export function SheetButtons({ cancel, busy, label, danger = false, disabled = false }: { cancel: () => void; busy: boolean; label: string; danger?: boolean; disabled?: boolean }) {
  return <>
    <button type="button" className="button secondary" onClick={cancel} disabled={busy}>Cancel</button>
    <button type="submit" className={"button " + (danger ? "danger" : "primary")} disabled={busy || disabled}>{busy && <span className="spinner" />}{label}</button>
  </>;
}

// A delete that can't be undone: the name has to be typed first.
export function ConfirmSheet({ title, warning, name, action, close, run }: {
  title: string; warning: string; name: string; action: string; close: () => void; run: () => Promise<void>;
}) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Sheet title={title} sub={warning} onClose={close} busy={busy}
      onSubmit={async (done) => {
        setBusy(true); setError("");
        try { await run(); setBusy(false); done(); } catch (e) { setBusy(false); setError((e as { message?: string }).message ?? "Something went wrong."); }
      }}
      footer={(_, cancel) => <SheetButtons cancel={cancel} busy={busy} label={action} danger disabled={typed !== name} />}>
      <Field label={<>Type <code>{name}</code> to confirm</>}>
        <input className="input mono" autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} spellCheck={false} />
      </Field>
      {error && <p className="error-text" role="alert">{error}</p>}
    </Sheet>
  );
}

/* ---------- Fields ---------- */

export function Field({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return <label className="field"><span className="field-label">{label}</span>{children}{hint && <small className="field-hint">{hint}</small>}</label>;
}

export function Select({ value, onChange, options, label }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; label: string }) {
  return (
    <select className="select" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; label: string }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button type="button" key={o.value} role="radio" aria-checked={value === o.value} className={value === o.value ? "on" : ""} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

/* ---------- Bits ---------- */

export function Empty({ icon, title, text, action }: { icon: ReactNode; title: string; text: ReactNode; action?: ReactNode }) {
  return <div className="empty"><div className="empty-icon">{icon}</div><strong>{title}</strong><p>{text}</p>{action}</div>;
}

export function Loading({ rows = 5 }: { rows?: number }) {
  return <div className="skeleton-list" role="status" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <span key={i} className="skeleton" style={{ width: `${88 - (i % 3) * 14}%` }} />)}</div>;
}

// A copy button that ticks for a moment. Secret values go through the clipboard that clears itself.
export function CopyButton({ value, label = "Copy", text }: { value: string; label?: string; text?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className={text ? "button secondary" : "icon-button"} aria-label={label} title={label}
      onClick={async () => { await envi.copy(value); setDone(true); setTimeout(() => setDone(false), 1400); }}>
      {done ? <Check /> : <Copy />}{text && (done ? "Copied" : text)}
    </button>
  );
}

// A secret shown once (a new API key, service token or password), with a copy button.
export function Once({ value, note }: { value: string; note: ReactNode }) {
  return (
    <div className="once">
      <div className="once-value"><code>{value}</code><CopyButton value={value} /></div>
      <p className="muted">{note}</p>
    </div>
  );
}

// A small menu that opens under a "more" button.
export function MoreMenu({ label, items }: { label: string; items: { label: string; icon?: ReactNode; danger?: boolean; run: () => void; hidden?: boolean }[] }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    addEventListener("mousedown", close);
    addEventListener("keydown", esc);
    return () => { removeEventListener("mousedown", close); removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div className="more" ref={box}>
      <button type="button" className="icon-button" aria-label={label} title={label} aria-expanded={open} onClick={() => setOpen(!open)}><MoreHorizontal /></button>
      {open && <div className="menu" role="menu">
        {items.filter((i) => !i.hidden).map((i) => (
          <button type="button" role="menuitem" key={i.label} className={i.danger ? "danger" : ""} onClick={() => { setOpen(false); i.run(); }}>{i.icon}{i.label}</button>
        ))}
      </div>}
    </div>
  );
}

export function PageHead({ title, sub, actions }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="page-head">
      <div className="page-title"><h1>{title}</h1>{sub && <p>{sub}</p>}</div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}
