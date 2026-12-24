import { LockKeyhole } from "lucide-react";
import SiteBadge, { type SiteName } from "./site-badge";

const ITEMS: [SiteName, string, string][] = [
  ["GitHub", "ada@example.com", "9fK2vQ7xLr0ZtB4m"],
  ["Notion", "ada@example.com", "Wq81mZsE5yHnP3cd"],
  ["Figma", "ada@example.com", "t6RjXo2UaV9kGb7N"],
  ["Spotify", "ada.l", "Lp4eDw0YiC8hSf1M"],
];

/** The same logins twice: readable on your device, and locked in the copy we would hold. */
export default function LockScene() {
  return <div className="lock-scene" aria-hidden="true">
    <div className="lock-side"><h4>On your device</h4>
      {ITEMS.map(([site, who]) => <div key={site}><SiteBadge name={site} /><span><b>{site}</b><small>{who}</small></span></div>)}
    </div>
    <span className="lock-seam"><LockKeyhole /></span>
    <div className="lock-side locked"><h4>On our servers</h4>
      {ITEMS.map(([site, , text]) => <div key={site}><code>{text}{[...text].reverse().join("")}</code></div>)}
    </div>
  </div>;
}
