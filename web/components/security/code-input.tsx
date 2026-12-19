"use client";
import { memo, useCallback, useEffect, useRef, type ChangeEvent, type ClipboardEvent, type KeyboardEvent } from "react";

// normalizeCodeDigits keeps only digits, first mapping full-width and
// Arabic-Indic digits to ASCII (NFKC handles full-width). An emoji or a
// letter normalises to "", which callers treat as "ignore this keystroke",
// never as a deletion.
// insertCodeDigits splices inserted digits in at box i, replacing the digits
// they cover: value "12" with "34" pasted at box 2 becomes "1234".
export function insertCodeDigits(value: string, i: number, inserted: string): string {
  return value.slice(0, i) + inserted + value.slice(i + inserted.length);
}

export function normalizeCodeDigits(raw: string): string {
  if (/^[0-9]+$/.test(raw)) return raw;
  let out = "";
  for (const ch of raw.normalize("NFKC")) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp >= 0x0660 && cp <= 0x0669) out += String(cp - 0x0660);
    else if (cp >= 0x06f0 && cp <= 0x06f9) out += String(cp - 0x06f0);
    else if (cp >= 0x30 && cp <= 0x39) out += ch;
  }
  return out;
}

// One box, memoized: a keystroke only re-renders the boxes whose digit changed, not all six.
const CodeBox = memo(function CodeBox({ digit, index, disabled, showError, errorId, registerBox, onChange, onKeyDown, onPaste }: {
  digit: string; index: number; disabled?: boolean; showError: boolean; errorId?: string;
  registerBox: (i: number, el: HTMLInputElement | null) => void;
  onChange: (i: number, e: ChangeEvent<HTMLInputElement>) => void;
  onKeyDown: (i: number, e: KeyboardEvent<HTMLInputElement>) => void;
  onPaste: (i: number, e: ClipboardEvent<HTMLInputElement>) => void;
}) {
  return <input
    ref={(el) => registerBox(index, el)}
    inputMode="numeric"
    autoComplete={index === 0 ? "one-time-code" : "off"}
    aria-label={"Digit " + (index + 1)}
    maxLength={6}
    aria-invalid={showError ? true : undefined}
    aria-describedby={showError ? errorId : undefined}
    disabled={disabled}
    value={digit}
    onChange={(e) => onChange(index, e)}
    onKeyDown={(e) => onKeyDown(index, e)}
    onPaste={(e) => onPaste(index, e)}
  />;
});

// CodeInput: six boxes for an authenticator code. Typing moves along, Backspace moves back, pasting fills
// every box, and the sixth digit calls onComplete. Multi-digit input (paste, SMS autofill, fast typing)
// splices in at the current box, replacing the digits it covers; it never discards earlier digits.
// Deletion happens only via Backspace / clearing a box, and because the value is a compact digit
// string with no gaps, deleting a digit shifts the following digits one box left.
export default function CodeInput({ value, onChange, onComplete, disabled, autoFocus = true, errorId, invalid }: {
  value: string; onChange: (v: string) => void; onComplete?: (v: string) => void; disabled?: boolean; autoFocus?: boolean; errorId?: string; invalid?: boolean;
}) {
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  const showError = invalid ?? false;
  const previous = useRef({ invalid: false, length: value.length });
  // Latest props for the stable box handlers: per-keystroke renders must not recreate them.
  const valueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  const onCompleteRef = useRef(onComplete);
  useEffect(() => { valueRef.current = value; onChangeRef.current = onChange; onCompleteRef.current = onComplete; });
  useEffect(() => { if (autoFocus) boxes.current[0]?.focus({ preventScroll: true }); }, [autoFocus]);
  useEffect(() => {
    const was = previous.current;
    previous.current = { invalid: showError, length: value.length };
    if (showError && (!was.invalid || (was.length === 6 && value.length === 0))) boxes.current[0]?.focus({ preventScroll: true });
  }, [showError, value]);
  const digits = value.padEnd(6, " ").slice(0, 6).split("");

  const registerBox = useCallback((i: number, el: HTMLInputElement | null) => { boxes.current[i] = el; }, []);
  const set = useCallback((next: string, focus: number) => {
    const previousLength = valueRef.current.length;
    const clean = normalizeCodeDigits(next).slice(0, 6);
    onChangeRef.current(clean);
    boxes.current[Math.min(focus, 5)]?.focus({ preventScroll: true });
    // Only the transition into a full code completes: replacing a digit in an
    // already-full code must not auto-submit a half-corrected single-use code.
    if (previousLength < 6 && clean.length === 6) onCompleteRef.current?.(clean);
  }, []);
  const spliceAt = useCallback((i: number, inserted: string) => {
    set(insertCodeDigits(valueRef.current, i, inserted), i + inserted.length);
  }, [set]);

  const handleChange = useCallback((i: number, e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const value = valueRef.current;
    if (raw === "") {
      // A genuinely cleared box (Backspace): remove its digit; later digits shift left.
      set(value.slice(0, i) + value.slice(i + 1), i);
      return;
    }
    const nativeData = (e.nativeEvent as InputEvent | undefined)?.data;
    let inserted: string;
    if (typeof nativeData === "string") {
      inserted = normalizeCodeDigits(nativeData);
      if (!inserted) return;
    } else {
      const cleaned = normalizeCodeDigits(raw);
      if (!cleaned) return;
      inserted = cleaned;
      const current = value[i] ?? "";
      if (cleaned.length > 1 && current) {
        if (cleaned.startsWith(current)) inserted = cleaned.slice(current.length);
        else if (cleaned.endsWith(current)) inserted = cleaned.slice(0, -current.length);
      }
      if (!inserted) return;
    }
    spliceAt(i, inserted);
  }, [set, spliceAt]);

  const handlePaste = useCallback((i: number, e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const inserted = normalizeCodeDigits(e.clipboardData.getData("text"));
    if (!inserted) return;
    spliceAt(i, inserted);
  }, [spliceAt]);

  const handleKeyDown = useCallback((i: number, e: KeyboardEvent<HTMLInputElement>) => {
    const current = valueRef.current;
    if (e.key === "Backspace" && !current[i] && i > 0) { e.preventDefault(); set(current.slice(0, i - 1) + current.slice(i), i - 1); }
    if (e.key === "ArrowLeft" && i > 0) boxes.current[i - 1]?.focus({ preventScroll: true });
    if (e.key === "ArrowRight" && i < 5) boxes.current[i + 1]?.focus({ preventScroll: true });
  }, [set]);

  return <div className="code-input" role="group" aria-label="Six-digit code">
    {digits.map((d, i) => <CodeBox
      key={i}
      index={i}
      digit={d.trim()}
      disabled={disabled}
      showError={showError}
      errorId={errorId}
      registerBox={registerBox}
      onChange={handleChange}
      onKeyDown={handleKeyDown}
      onPaste={handlePaste}
    />)}
  </div>;
}
