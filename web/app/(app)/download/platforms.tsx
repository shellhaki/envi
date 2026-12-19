"use client";
import { useState, useSyncExternalStore } from "react";
import CopyCommand from "../auth/copy-command";
import Select from "@/components/select";

// Installs the newest Envi.app from GitHub Releases. A terminal download skips macOS's "could not verify"
// prompt, which a browser download of an app that isn't notarized always gets.
const DESKTOP = "curl -fsSL https://install.envisecrets.com/desktop.sh | sh";

type Platform = "mac" | "windows" | "linux";

const NAMES: Record<Platform, string> = { mac: "macOS", windows: "Windows", linux: "Linux" };
const OPTIONS = (Object.keys(NAMES) as Platform[]).map((value) => ({ value, label: NAMES[value] }));

const CLI: Record<Platform, string> = {
  mac: "curl -fsSL https://install.envisecrets.com | sh",
  linux: "curl -fsSL https://install.envisecrets.com | sh",
  windows: "irm https://install.envisecrets.com/install.ps1 | iex",
};

// Guesses the visitor's system from the most specific hint the browser gives. The page renders for macOS
// first and switches once the browser says otherwise.
function detect(): Platform {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string }; maxTouchPoints?: number };
  const ua = nav.userAgent.toLowerCase();
  const hint = (nav.userAgentData?.platform || nav.platform || nav.userAgent).toLowerCase();
  // Mobile browsers cannot run the macOS desktop installer, so route them to
  // the CLI path (linux) instead of falling through to mac. Checked first:
  // Android UAs also contain "linux", and iPads report MacIntel with touch.
  if (/iphone|ipad|ipod|android/.test(ua) || /iphone|ipad|ipod|android/.test(hint) || (hint.includes("macintel") && (nav.maxTouchPoints ?? 0) > 1)) return "linux";
  if (hint.startsWith("win")) return "windows";
  if (hint.includes("linux") || hint.includes("x11") || hint.includes("chrome os")) return "linux";
  return "mac";
}

// The system never changes while the page is open, so there is nothing to listen to.
const subscribe = () => () => {};

export default function Platforms() {
  const detected = useSyncExternalStore(subscribe, detect, () => "mac" as Platform);
  const [chosen, setPlatform] = useState<Platform | null>(null);
  const platform = chosen ?? detected;
  const ready = platform === "mac";

  return <div className="download-cards">
    <section className="download-card">
      <div className="download-top">
        <span className="download-top-label">Operating system</span>
        <Select options={OPTIONS} value={platform} onChange={(v) => setPlatform(v as Platform)} ariaLabel="Operating system" />
      </div>
      <h2>{ready ? `Envi for ${NAMES[platform]}` : `Envi desktop for ${NAMES[platform]}`}</h2>
      <p>
        {ready
          ? "A menu bar panel and a window for your secrets. Run this in Terminal: it installs Envi in Applications and opens it. It updates itself after that."
          : `The CLI works on ${NAMES[platform]} today.`}
      </p>
      <div className="download-row">
        {ready
          ? <div className="download-command"><CopyCommand command={DESKTOP} /></div>
          : <p className="download-soon">Desktop app coming soon for {NAMES[platform]} — <a href="#cli">use the CLI below</a>.</p>}
      </div>
      <div className="download-meta">
        <span>{ready ? "Minimum requirements" : "Availability"}</span>
        <p>{ready ? "macOS 10.15 or later, Apple silicon or Intel. Free." : "In development — use the CLI on this system today."}</p>
      </div>
    </section>

    <section className="download-card" id="cli" tabIndex={-1}>
      <h2>Download via CLI</h2>
      <p>Install the envi command line tool. {platform === "mac" ? <>It runs your apps with their secrets, and <code>envi desktop</code> opens the Mac app.</> : "It runs your apps with their secrets on this system."}</p>
      <div className="download-command"><CopyCommand command={CLI[platform]} /></div>
      <div className="download-meta">
        <span>What it does</span>
        <p>
          {platform === "windows"
            ? "Run it in PowerShell. It downloads the newest envi release from GitHub, checks it and adds it to your PATH."
            : "Run it in a terminal. It downloads the newest envi release from GitHub, checks it and puts it on your PATH."}
        </p>
      </div>
    </section>
  </div>;
}

