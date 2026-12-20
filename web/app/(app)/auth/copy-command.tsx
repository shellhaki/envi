"use client";
import { useNotify } from "@/components/toast";
import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

// CopyCommand is one shell command with a button that copies it.
export default function CopyCommand({ command }: { command: string }) {
  const notify = useNotify();
  const [copied, setCopied] = useState(false);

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
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      notify("Command copied");
      copyTimer.current = setTimeout(() => {
        copyTimer.current = null;
        setCopied(false);
      }, 1500);
    } catch {
      // Clipboard refused (an insecure origin, say): the command is still there to select by hand.
      notify("Copy failed. Select the command and copy it manually.", "error");
    }
  }
  return <>
    <div className="copy-command">
      <code><span aria-hidden>$</span> {command}</code>
      <button type="button" onClick={copy} aria-label={copied ? "Copied" : "Copy command"}>{copied ? <Check /> : <Copy />}</button>
    </div>
  </>;
}
