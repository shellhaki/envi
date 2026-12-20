"use client";
import { useCallback, useMemo, useRef, useState } from "react";
import { Check, Eye, EyeOff, X } from "@/components/icons";
import { MIN_PASSWORD_LENGTH } from "@/lib/password";

const STRENGTH_KINDS = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/];

// strength scores a password 0 to 4 from its length and the kinds of characters in it. A hint for the
// person, not a rule: the only rule is the minimum length.
export function strength(password: string): number {
  if (password.length < MIN_PASSWORD_LENGTH) return 0;
  const kinds = STRENGTH_KINDS.filter((r) => r.test(password)).length;
  let score = 1;
  if (password.length >= 14) score++;
  if (password.length >= 20 || kinds >= 3) score++;
  if (password.length >= 16 && kinds >= 3) score++;
  return Math.min(score, 4);
}

const LABELS = ["Too short", "Weak", "Fair", "Good", "Strong"];

// PasswordFields: a new password with show/hide and a strength meter, then the repeat with a match check.
export default function PasswordFields({ value, repeat, onChange, onRepeat, autoFocus = true }: {
  value: string; repeat: string; onChange: (v: string) => void; onRepeat: (v: string) => void; autoFocus?: boolean;
}) {
  const [shown, setShown] = useState(false);
  const [repeatBlurred, setRepeatBlurred] = useState(false);
  const focusedField = useRef<HTMLInputElement | null>(null);
  // Focus on mount without the browser scroll jump autoFocus causes.
  const focusOnMount = useCallback((el: HTMLInputElement | null) => {
    if (el && autoFocus && focusedField.current !== el) { focusedField.current = el; el.focus({ preventScroll: true }); }
  }, [autoFocus]);
  const score = useMemo(() => strength(value), [value]);
  const matches = repeat.length > 0 && repeat === value;
  const mismatched = repeat.length > 0 && repeat !== value && (repeatBlurred || (value.length > 0 && repeat.length >= value.length));
  return <div className="password-fields">
    <label>New password
      <span className="input-with-button">
        <input ref={focusOnMount} required minLength={MIN_PASSWORD_LENGTH} type={shown ? "text" : "password"} autoComplete="new-password" value={value} onChange={(e) => onChange(e.target.value)} />
        <button type="button" className="input-button" aria-label={shown ? "Hide password" : "Show password"} onClick={() => setShown((v) => !v)}>{shown ? <EyeOff /> : <Eye />}</button>
      </span>
    </label>
    <div className={`strength s${value ? score : "-empty"}`} aria-live="polite">
      <span className="strength-bars" aria-hidden="true"><i /><i /><i /><i /></span>
      <small>{value ? LABELS[score] : `At least ${MIN_PASSWORD_LENGTH} characters. A few words you'll remember work well.`}</small>
    </div>
    <label>Repeat it
      <span className="input-with-button">
        <input required minLength={MIN_PASSWORD_LENGTH} type={shown ? "text" : "password"} autoComplete="new-password" value={repeat} aria-invalid={mismatched ? true : undefined} aria-describedby="repeat-hint" onChange={(e) => onRepeat(e.target.value)} onBlur={() => setRepeatBlurred(true)} />
        {matches && <span className="input-button ok" role="img" aria-label="Passwords match"><Check aria-hidden="true" /></span>}
        {mismatched && <span className="input-button mismatch" role="img" aria-label="Passwords do not match yet"><X width={16} height={16} aria-hidden="true" /></span>}
      </span>
    </label>
    <span id="repeat-hint" className={matches ? "repeat-hint ok" : "repeat-hint"} role="status">{matches ? "Passwords match" : mismatched ? "Passwords don't match yet" : ""}</span>
  </div>;
}
