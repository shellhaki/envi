"use client";
import { useState, useSyncExternalStore } from "react";
import CopyCommand from "../auth/copy-command";
import Select from "@/components/select";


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
  // Mobile browsers route to the CLI path (linux) instead of mac. Checked first:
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

  return <div className="download-cards">
    <section className="download-card" id="cli" tabIndex={-1}>
      <div className="download-top">
        <span className="download-top-label">Operating system</span>
        <Select options={OPTIONS} value={platform} onChange={(v) => setPlatform(v as Platform)} ariaLabel="Operating system" />
      </div>
      <h2>Envi for {NAMES[platform]}</h2>
      <p>Install the envi command line tool. It runs your apps with their secrets on this system.</p>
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

