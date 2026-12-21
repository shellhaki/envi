"use client";

import { useId, useState } from "react";
import Select from "@/components/select";
import styles from "./access-expiry.module.css";

const durations = [
  { value: "30", label: "30 minutes" },
  { value: "40", label: "40 minutes" },
  { value: "60", label: "1 hour" },
  { value: "custom", label: "Custom" },
];

export function accessMinutes(form: FormData): number | null | undefined {
  if (form.has("access_expiry_unchanged")) return undefined;
  if (!form.has("access_expiry")) return null;
  const duration = form.get("access_duration");
  if (duration === "current") return undefined;
  return Number(duration === "custom" ? form.get("access_custom_minutes") : duration);
}

export function AccessSwitch({ name, label, hint, defaultChecked, checked, onChange }: {
  name: string; label: string; hint: string; defaultChecked?: boolean; checked?: boolean;
  onChange?: (checked: boolean) => void;
}) {
  const hintId = useId();
  return <label className={styles.switch}>
    <span><strong>{label}</strong><small id={hintId}>{hint}</small></span>
    <input type="checkbox" role="switch" name={name} aria-label={label} aria-describedby={hintId}
      defaultChecked={defaultChecked} checked={checked} onChange={onChange && ((event) => onChange(event.target.checked))} />
  </label>;
}

export default function AccessExpiry({ expiresAt, hint }: { expiresAt?: string | null; hint: string }) {
  const [enabled, setEnabled] = useState(Boolean(expiresAt));
  const [duration, setDuration] = useState(expiresAt ? "current" : "30");
  return <div className={styles.group}>
    {expiresAt === null && !enabled && <input type="hidden" name="access_expiry_unchanged" value="yes" />}
    <AccessSwitch name="access_expiry" label="Access expiry" hint={hint} checked={enabled} onChange={setEnabled} />
    {enabled && <div className={styles.duration}>
      <Select name="access_duration" ariaLabel="Access duration" value={duration} onChange={setDuration}
        options={expiresAt ? [{ value: "current", label: "Keep current deadline" }, ...durations] : durations} />
      {duration === "current" && expiresAt && <small>Deadline {new Date(expiresAt).toLocaleString()}</small>}
      {duration === "custom" && <label>Duration in minutes
        <input name="access_custom_minutes" type="number" inputMode="numeric" min={1} max={525600} step={1} required placeholder="45" />
      </label>}
    </div>}
  </div>;
}
