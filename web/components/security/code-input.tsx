"use client";
import { useRef } from "react";

// CodeInput: six boxes for an authenticator code. Typing moves along, Backspace moves back, pasting fills
// every box, and the sixth digit calls onComplete.
export default function CodeInput({ value, onChange, onComplete, disabled, autoFocus = true }: {
  value: string; onChange: (v: string) => void; onComplete?: (v: string) => void; disabled?: boolean; autoFocus?: boolean;
}) {
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  const digits = value.padEnd(6, " ").slice(0, 6).split("");

  function set(next: string, focus: number) {
    const clean = next.replace(/\D/g, "").slice(0, 6);
    onChange(clean);
    boxes.current[Math.min(focus, 5)]?.focus();
    if (clean.length === 6) onComplete?.(clean);
  }

  return <div className="code-input" role="group" aria-label="Six-digit code">
    {digits.map((d, i) => <input
      key={i}
      ref={(el) => { boxes.current[i] = el; }}
      autoFocus={autoFocus && i === 0}
      inputMode="numeric"
      autoComplete={i === 0 ? "one-time-code" : "off"}
      aria-label={`Digit ${i + 1}`}
      maxLength={6}
      disabled={disabled}
      value={d.trim()}
      onChange={(e) => {
        const typed = e.target.value.replace(/\D/g, "");
        if (typed.length > 1) return set(typed, typed.length);
        set(value.slice(0, i) + typed + value.slice(i + 1), typed ? i + 1 : i);
      }}
      onKeyDown={(e) => {
        if (e.key === "Backspace" && !digits[i].trim() && i > 0) { e.preventDefault(); set(value.slice(0, i - 1) + value.slice(i), i - 1); }
        if (e.key === "ArrowLeft" && i > 0) boxes.current[i - 1]?.focus();
        if (e.key === "ArrowRight" && i < 5) boxes.current[i + 1]?.focus();
      }}
      onPaste={(e) => { e.preventDefault(); set(e.clipboardData.getData("text"), 5); }}
    />)}
  </div>;
}
