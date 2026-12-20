"use client";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Check, Clipboard, Container, Monitor, Server, Terminal, Workflow } from "@/components/icons";

// Getting started, one tab per place Envi runs. Each tab is the real commands, copyable in one go.

type Tab = { id: string; label: string; icon: typeof Server; file: string; lines: string[] };

const TABS: Tab[] = [
  {
    id: "instance", label: "Your server", icon: Server, file: "ssh root@your-server",
    lines: [
      "# Installs the dashboard, the API, Postgres and Redis, with HTTPS",
      "curl -fsSL https://install.envisecrets.com | sh -s instance",
      "",
      "# Then, any time",
      "envi-instance status",
      "envi-instance backup",
      "envi-instance update",
    ],
  },
  {
    id: "cli", label: "macOS & Linux", icon: Terminal, file: "~/code/northwind-api",
    lines: [
      "curl -fsSL https://install.envisecrets.com | sh",
      "",
      "envi auth          # Envi Cloud or your own instance",
      "envi init          # link this folder to a project",
      "envi push          # encrypt and upload your .env",
      "envi run -- npm start",
    ],
  },
  {
    id: "windows", label: "Windows", icon: Monitor, file: "PowerShell",
    lines: [
      "irm https://install.envisecrets.com/install.ps1 | iex",
      "",
      "envi auth",
      "envi init",
      "envi run -- npm start",
    ],
  },
  {
    id: "docker", label: "Docker", icon: Container, file: "Dockerfile",
    lines: [
      "FROM node:22-slim",
      "RUN apt-get update && apt-get install -y curl",
      "RUN curl -fsSL https://install.envisecrets.com | ENVI_INSTALL_DIR=/usr/local/bin sh",
      "COPY . /app",
      "WORKDIR /app",
      "# ENVI_TOKEN is a service token, passed in at runtime",
      'CMD ["envi", "run", "--", "node", "server.js"]',
    ],
  },
  {
    id: "ci", label: "GitHub Actions", icon: Workflow, file: ".github/workflows/deploy.yml",
    lines: [
      "- uses: actions/checkout@v4",
      "",
      "- name: Install envi",
      "  run: |",
      "    curl -fsSL https://install.envisecrets.com | sh",
      '    echo "$HOME/.local/bin" >> "$GITHUB_PATH"',
      "",
      "- name: Deploy",
      "  run: envi run -- ./deploy.sh",
      "  env:",
      "    ENVI_TOKEN: ${{ secrets.ENVI_TOKEN }}",
    ],
  },
];

// Joined once at module load, so copy() never rebuilds the payload string.
export const COPY_TEXT: Record<string, string> = Object.fromEntries(TABS.map((t) => [t.id, t.lines.join("\n")]));

// Memoised so a copy-state toggle re-render does not rebuild the tab row;
// every prop passed in is stable (see InstallTabs).
const InstallTabButton = memo(function InstallTabButton({ id, label, icon: Icon, selected, index, onSelect, onKeyDown, buttonRef }: {
  id: string;
  label: string;
  icon: Tab["icon"];
  selected: boolean;
  index: number;
  onSelect: (id: string) => void;
  onKeyDown: (e: KeyboardEvent<HTMLButtonElement>, index: number) => void;
  buttonRef: (el: HTMLButtonElement | null) => void;
}) {
  return <button ref={buttonRef} id={`install-tab-${id}`} role="tab" aria-selected={selected} aria-controls={selected ? `install-panel-${id}` : undefined} tabIndex={selected ? 0 : -1} className={selected ? "active" : undefined} onClick={() => onSelect(id)} onKeyDown={(e) => onKeyDown(e, index)}>
    <span className="install-tab-icon"><Icon /></span>{label}
  </button>;
});

// Highlighting runs its regex splits per line; memoising on the (module-stable)
// tab means copy toggles and hover re-renders reuse the built lines.
const CodeLines = memo(function CodeLines({ tab }: { tab: Tab }) {
  const lines = useMemo(() => tab.lines.map(highlight), [tab]);
  return <pre key={tab.id}>{lines.map((line, i) => <span key={i} className="code-line">
    <span className="code-num" aria-hidden="true">{i + 1}</span>
    <code>{line}</code>
  </span>)}</pre>;
});

// Single-flight + generation guard for the copy button: only one clipboard
// write runs at a time, and a write that settles after the user switched tabs
// (which invalidates the generation) must not flash feedback on the new tab.
export function createCopyGuard() {
  let generation = 0;
  let inFlight = false;
  return {
    begin(): number | null {
      if (inFlight) return null;
      inFlight = true;
      return ++generation;
    },
    isCurrent(candidate: number) { return candidate === generation; },
    invalidate() { generation += 1; },
    settle() { inFlight = false; },
  };
}

export default function InstallTabs() {
  const [active, setActive] = useState(TABS[0].id);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Bumped on every copy/tab change: a clipboard write that settles after the
  // user has moved on must not flash "Copied" on the wrong tab or leak a timer.
  const copyGuard = useMemo(() => createCopyGuard(), []);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const tab = TABS.find((t) => t.id === active) ?? TABS[0];

  // Stable per-tab ref setters: inline refs detach and reattach on every render.
  const tabRefSetters = useMemo(() => TABS.map((_, index) => (el: HTMLButtonElement | null) => { tabRefs.current[index] = el; }), []);

  useEffect(() => () => {
    copyGuard.invalidate();
    if (copyTimer.current !== null) clearTimeout(copyTimer.current);
  }, [copyGuard]);

  const clearCopyTimer = useCallback(() => {
    if (copyTimer.current !== null) {
      clearTimeout(copyTimer.current);
      copyTimer.current = null;
    }
  }, []);

  const selectTab = useCallback((id: string) => {
    copyGuard.invalidate();
    clearCopyTimer();
    setCopied(false);
    setCopyFailed(false);
    setActive(id);
  }, [clearCopyTimer, copyGuard]);

  const onTabKeyDown = useCallback((e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (e.key === "ArrowRight") nextIndex = (index + 1) % TABS.length;
    else if (e.key === "ArrowLeft") nextIndex = (index - 1 + TABS.length) % TABS.length;
    else if (e.key === "Home") nextIndex = 0;
    else if (e.key === "End") nextIndex = TABS.length - 1;
    else return;
    e.preventDefault();
    const next = TABS[nextIndex];
    selectTab(next.id);
    tabRefs.current[nextIndex]?.focus();
  }, [selectTab]);

  const copy = useCallback(async () => {
    // One write at a time: a second click while the first is still settling
    // used to race two timers and revert the check icon early.
    const generation = copyGuard.begin();
    if (generation === null) return;
    clearCopyTimer();
    // Optimistic feedback: the icon flips on click, not after the clipboard
    // round trip; a failure below reverts it and shows the error instead.
    setCopyFailed(false);
    setCopied(true);
    try {
      await navigator.clipboard.writeText(COPY_TEXT[tab.id] ?? tab.lines.join("\n"));
      if (!copyGuard.isCurrent(generation)) return;
      copyTimer.current = setTimeout(() => {
        copyTimer.current = null;
        setCopied(false);
      }, 1600);
    } catch {
      if (!copyGuard.isCurrent(generation)) return;
      setCopied(false);
      setCopyFailed(true);
    } finally {
      copyGuard.settle();
    }
  }, [tab, clearCopyTimer, copyGuard]);

  return <div className="install-tabs">
    <div className="install-tab-row" role="tablist">
      {TABS.map(({ id, label, icon }, index) => <InstallTabButton key={id} id={id} label={label} icon={icon} selected={id === active} index={index} onSelect={selectTab} onKeyDown={onTabKeyDown} buttonRef={tabRefSetters[index]} />)}
    </div>
    <div className="code-window" role="tabpanel" id={`install-panel-${tab.id}`} aria-labelledby={`install-tab-${tab.id}`} tabIndex={0}>
      <div className="code-head">
        <span>{tab.file}</span>
        <span aria-live="polite" className="sr-only">{copied ? "Copied" : copyFailed ? "Copy failed — select the code to copy it manually" : ""}</span>
        <button className="icon-button" onClick={copy} aria-label={copied ? "Copied" : `Copy ${tab.label} install commands`}>{copied ? <Check /> : <Clipboard />}</button>
      </div>
      {copyFailed && <p className="code-copy-error">Copy failed — select the code to copy it manually</p>}
      <CodeLines tab={tab} />
    </div>
  </div>;
}

// highlight colours comments, strings and the envi commands; everything else stays plain.
function highlight(line: string) {
  if (line.trimStart().startsWith("#")) return <span className="tok-comment">{line}</span>;
  const comment = line.indexOf("  #");
  const code = comment >= 0 ? line.slice(0, comment) : line;
  const parts = code.split(/("[^"]*"|https:\/\/\S+|\benvi(?:-instance)?\b)/g);
  return <>
    {parts.map((part, i) => /^"/.test(part) || /^https:/.test(part)
      ? <span key={i} className="tok-string">{part}</span>
      : /^envi/.test(part) ? <span key={i} className="tok-cmd">{part}</span> : part)}
    {comment >= 0 && <span className="tok-comment">{line.slice(comment)}</span>}
  </>;
}
