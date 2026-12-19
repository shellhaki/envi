"use client";

import { useEffect, useRef } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { workspaces, workspaceHref, type Workspace } from "./workspaces";

export default function WorkspaceSwitcher({ workspace }: { workspace: Workspace }) {
  const disclosure = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);

  useEffect(() => {
    const dismiss = (event: PointerEvent) => {
      if (disclosure.current && !disclosure.current.contains(event.target as Node)) {
        disclosure.current.open = false;
      }
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, []);

  return <details className="vw-switcher" ref={disclosure} onKeyDown={event => {
    if (event.key === "Escape" && disclosure.current?.open) {
      disclosure.current.open = false;
      trigger.current?.focus();
    }
  }}>
    <summary ref={trigger} aria-label={`Switch workspace, current workspace ${workspace.name} (${workspace.type})`}>
      <span className="vw-initial">{workspace.initials}</span>
      <span><strong>{workspace.name}</strong><small>{workspace.type}</small></span>
      <ChevronsUpDown aria-hidden="true" />
    </summary>
    <nav className="vw-switcher-list" aria-label="Switch workspace">
      {workspaces.map(option => <a key={option.id} href={workspaceHref(option)}
        aria-current={option.id === workspace.id ? "true" : undefined}>
        <span className="vw-initial">{option.initials}</span>
        <span><strong>{option.name}</strong><small>{option.type}</small></span>
        {option.id === workspace.id && <Check aria-hidden="true" />}
      </a>)}
    </nav>
  </details>;
}
