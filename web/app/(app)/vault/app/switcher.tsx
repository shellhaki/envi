"use client";

import { useEffect, useRef } from "react";
import { Building2, Check, ChevronsUpDown, BriefcaseBusiness, LockKeyhole } from "@/components/icons";
import { workspaces, workspaceHref, type Workspace } from "./workspaces";

const icons = { Personal: LockKeyhole, Business: Building2, Agency: BriefcaseBusiness };

function WorkspaceIcon({ workspace }: { workspace: Workspace }) {
  const Icon = icons[workspace.type];
  return <span className="vw-initial"><Icon aria-hidden="true" /></span>;
}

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
      event.preventDefault();
      disclosure.current.open = false;
      trigger.current?.focus();
    }
  }}>
    <summary ref={trigger} aria-label={`Switch workspace, current workspace ${workspace.name} (${workspace.type})`}>
      <WorkspaceIcon workspace={workspace} />
      <span><strong>{workspace.name}</strong><small>{workspace.type}</small></span>
      <ChevronsUpDown aria-hidden="true" />
    </summary>
    <nav className="vw-switcher-list" aria-label="Switch workspace">
      {workspaces.map(option => <a key={option.id} href={workspaceHref(option)}
        aria-current={option.id === workspace.id ? "true" : undefined}>
        <WorkspaceIcon workspace={option} />
        <span><strong>{option.name}</strong><small>{option.type}</small></span>
        {option.id === workspace.id && <Check aria-hidden="true" />}
      </a>)}
    </nav>
  </details>;
}
