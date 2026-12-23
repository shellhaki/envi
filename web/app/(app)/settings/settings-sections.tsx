"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { CircleUserRound, Fingerprint, KeyRound, Laptop, Palette, UserCog } from "lucide-react";
import SectionNavigation from "@/components/section-navigation";

const sections = [
  { id: "account", label: "Account", icon: CircleUserRound },
  { id: "security", label: "Security", icon: Fingerprint },
  { id: "api-keys", label: "API keys", icon: KeyRound },
  { id: "agents", label: "Agents", icon: UserCog },
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "device", label: "This device", icon: Laptop },
] as const;

function subscribe(change: () => void) {
  window.addEventListener("hashchange", change);
  window.addEventListener("popstate", change);
  return () => {
    window.removeEventListener("hashchange", change);
    window.removeEventListener("popstate", change);
  };
}

export default function SettingsSections({ panels }: { panels: Record<typeof sections[number]["id"], ReactNode> }) {
  const hash = useSyncExternalStore(subscribe, () => location.hash.slice(1), () => "account");
  const current = sections.find(section => section.id === hash) ?? sections[0];
  return <>
    <SectionNavigation label="Settings sections" items={sections.map(({ id, label, icon: Icon }) => ({
      href: "#" + id, label, active: id === current.id, icon: <Icon aria-hidden="true" />,
    }))} />
    <div key={current.id} className="settings-panels">{panels[current.id]}</div>
  </>;
}
