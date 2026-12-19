"use client";
import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

// CopyCommand is one shell command with a button that copies it.
export default function CopyCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState("");
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (copyTimer.current !== null) clearTimeout(copyTimer.current);
  }, []);
  function clearCopyTimer() {
    if (copyTimer.current !== null) {
      clearTimeout(copyTimer.current);
      copyTimer.current = null;
    }
  }
  async function copy() {
    clearCopyTimer();
    setCopied(false);
    setCopyError("");
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      copyTimer.current = setTimeout(() => {
        copyTimer.current = null;
        setCopied(false);
      }, 1500);
    } catch {
      // Clipboard refused (an insecure origin, say): the command is still there to select by hand.
      setCopyError("Copy failed — select the command and copy it manually.");
    }
  }
  return <>
    <div className="copy-command">
      <code><span aria-hidden>$</span> {command}</code>
      <button type="button" onClick={copy} aria-label={copied ? "Copied" : "Copy command"}>{copied ? <Check /> : <Copy />}</button>
    </div>
    {copyError && <p className="form-error copy-command-error">{copyError}</p>}
    <span role="status" aria-live="polite" className="sr-only">{copied ? "Command copied" : copyError}</span>
  </>;
}
