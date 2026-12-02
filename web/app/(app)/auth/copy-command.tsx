"use client";
import { useState } from "react";
import { Check, Copy } from "lucide-react";

// CopyCommand is one shell command with a button that copies it.
export default function CopyCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard refused (an insecure origin, say): the command is still there to select by hand.
    }
  }
  return <div className="copy-command">
    <code><span aria-hidden>$</span> {command}</code>
    <button type="button" onClick={copy} aria-label={copied ? "Copied" : "Copy command"}>{copied ? <Check /> : <Copy />}</button>
  </div>;
}
