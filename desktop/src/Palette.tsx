// The command menu (Command-K): jump to a page, project or environment, copy a secret, or run an action.
import { ArrowRight, Copy, Folder, Layers, Zap } from "lucide-react";
import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Page, useApp } from "./app";
import { envi } from "./lib/envi";
import { matches } from "./lib/format";
import { Kbd } from "./ui";

type Item = { id: string; group: string; label: string; hint?: string; icon: ReactNode; keys?: string; run: () => void };

const PAGES: [Page, string][] = [
  ["overview", "Overview"], ["secrets", "Secrets"], ["compare", "Compare environments"], ["sharing", "Sharing"],
  ["tokens", "Service tokens"], ["activity", "Activity"], ["settings", "Settings"],
];

export default function Palette({ close, newProject }: { close: () => void; newProject: () => void }) {
  const app = useApp();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);

  const items = useMemo<Item[]>(() => {
    const out: Item[] = [];
    const action = (id: string, label: string, keys: string, run: () => void, show = true) =>
      show && out.push({ id, group: "Actions", label, icon: <Zap />, keys, run });
    const ask = (name: string) => () => { app.go("secrets"); app.ask(name); };
    action("new-secret", "Add secrets", "⌘N", ask("new-secret"), !!app.env);
    action("import", "Import a .env file", "⌘O", ask("import"), !!app.env);
    action("copy-env", `Copy ${app.env?.Name ?? "environment"} as .env`, "⇧⌘C", ask("copy-env"), !!app.env);
    action("new-environment", "New environment", "⌥⌘N", ask("new-environment"), !!app.project);
    action("new-project", "New project", "⇧⌘N", newProject, app.canCreateProject);
    action("invite", app.selfHosted ? "Give someone access" : "Invite a collaborator", "", () => { app.go(app.selfHosted ? "users" : "sharing"); app.ask("invite"); }, !!app.project && (!app.selfHosted || app.isAdmin));
    action("token", "Create a service token", "", () => { app.go("tokens"); app.ask("new-token"); }, !!app.env);
    action("approve", "Approve a CLI sign-in", "", () => { app.go("settings"); app.ask("approve"); });

    for (const [page, label] of PAGES) out.push({ id: "go:" + page, group: "Go to", label, icon: <ArrowRight />, run: () => app.go(page) });
    if (!app.selfHosted && app.instance?.billing) out.push({ id: "go:billing", group: "Go to", label: "Billing", icon: <ArrowRight />, run: () => app.go("billing") });
    if (app.selfHosted && app.isAdmin) out.push({ id: "go:users", group: "Go to", label: "Users", icon: <ArrowRight />, run: () => app.go("users") });
    if (app.who) out.push({ id: "go:admin", group: "Go to", label: "Admin", icon: <ArrowRight />, run: () => app.go("admin") });

    for (const e of app.envs ?? []) {
      out.push({ id: "env:" + e.ID, group: "Environments", label: e.Name, hint: e.Production ? "Production" : app.project?.Name, icon: <Layers />, run: () => { app.pickEnv(e.ID); if (!["secrets", "compare"].includes(app.page)) app.go("secrets"); } });
    }
    for (const p of app.projects ?? []) {
      out.push({ id: "project:" + p.ID, group: "Projects", label: p.Name, icon: <Folder />, run: () => app.pickProject(p.ID) });
    }
    // Secrets only show once something is typed, so the list starts short.
    if (query.trim() && app.snap) {
      for (const k of Object.keys(app.snap.values).sort()) {
        out.push({ id: "secret:" + k, group: `Copy from ${app.env?.Name ?? ""}`, label: k, icon: <Copy />, run: async () => { await envi.copy(app.snap!.values[k]); app.notify(`Copied ${k}. The clipboard clears in 30 seconds.`); } });
      }
    }
    return out.filter((i) => matches(`${i.label} ${i.hint ?? ""} ${i.group}`, query));
  }, [app, query, newProject]);

  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function run(i: Item) { close(); i.run(); }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === "Enter" && items[active]) { e.preventDefault(); run(items[active]); }
    else if (e.key === "Escape") { e.preventDefault(); close(); }
  }

  let lastGroup = "";
  return (
    <div className="palette-backdrop" onMouseDown={close}>
      <div className="palette" role="dialog" aria-label="Command menu" onMouseDown={(e) => e.stopPropagation()} onKeyDown={onKey}>
        <input className="palette-input" autoFocus placeholder="Type a command, page, project or secret name" value={query} onChange={(e) => setQuery(e.target.value)} spellCheck={false}
          role="combobox" aria-expanded="true" aria-controls="palette-list" aria-activedescendant={items[active] ? `pi-${active}` : undefined} />
        <div className="palette-list" id="palette-list" role="listbox" ref={list}>
          {items.length === 0 && <p className="palette-empty">Nothing matches "{query}".</p>}
          {items.map((item, i) => {
            const head = item.group !== lastGroup ? <div className="palette-group" key={"g" + item.group}>{item.group}</div> : null;
            lastGroup = item.group;
            return [
              head,
              <button key={item.id} id={`pi-${i}`} data-index={i} role="option" aria-selected={i === active} className={"palette-item" + (i === active ? " active" : "")}
                onMouseMove={() => setActive(i)} onClick={() => run(item)}>
                {item.icon}<span className="grow">{item.label}</span>{item.hint && <span className="muted">{item.hint}</span>}{item.keys && <Kbd>{item.keys}</Kbd>}
              </button>,
            ];
          })}
        </div>
        <div className="palette-foot"><span><Kbd>↑</Kbd><Kbd>↓</Kbd> move</span><span><Kbd>↵</Kbd> run</span><span><Kbd>esc</Kbd> close</span></div>
      </div>
    </div>
  );
}
