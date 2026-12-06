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
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const hint = (nav.userAgentData?.platform || nav.platform || nav.userAgent).toLowerCase();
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
        <div className="download-os" aria-hidden>
          <AppleIcon className={platform === "mac" ? "on" : ""} />
          <WindowsIcon className={platform === "windows" ? "on" : ""} />
          <LinuxIcon className={platform === "linux" ? "on" : ""} />
        </div>
        <Select options={OPTIONS} value={platform} onChange={(v) => setPlatform(v as Platform)} ariaLabel="Operating system" />
      </div>
      <h2>Envi for {NAMES[platform]}</h2>
      <p>
        {ready
          ? "A menu bar panel and a window for your secrets. Run this in Terminal: it installs Envi in Applications and opens it. It updates itself after that."
          : `The desktop app is coming soon to ${NAMES[platform]}. The CLI works there today.`}
      </p>
      <div className="download-row">
        {ready
          ? <div className="download-command"><CopyCommand command={DESKTOP} /></div>
          : <button type="button" className="button secondary large" disabled>Coming soon</button>}
      </div>
      <div className="download-meta">
        <span>Minimum requirements</span>
        <p>{ready ? "macOS 10.15 or later, Apple silicon or Intel. Free." : "Not available yet."}</p>
      </div>
    </section>

    <section className="download-card">
      <h2>Download via CLI</h2>
      <p>Install the envi command line tool. It runs your apps with their secrets, and <code>envi desktop</code> opens the Mac app.</p>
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

type IconProps = { className?: string };

function AppleIcon({ className }: IconProps) {
  return <svg className={className} viewBox="0 0 24 24" fill="currentColor"><path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" /></svg>;
}

function WindowsIcon({ className }: IconProps) {
  return <svg className={className} viewBox="0 0 24 24" fill="currentColor"><path d="M2 2h9.5v9.5H2zM12.5 2H22v9.5h-9.5zM2 12.5h9.5V22H2zM12.5 12.5H22V22h-9.5z" /></svg>;
}

// A plain penguin: body, belly cut out, two eyes and feet.
function LinuxIcon({ className }: IconProps) {
  return <svg className={className} viewBox="0 0 24 24" fill="currentColor">
    <path fillRule="evenodd" d="M12 1.5c-3 0-4.6 2.4-4.6 5.4 0 1.6-.6 2.9-1.6 4.4-1.3 2-2.3 4.1-2.3 6.3 0 1.3.5 2.3 1.4 2.9h14.2c.9-.6 1.4-1.6 1.4-2.9 0-2.2-1-4.3-2.3-6.3-1-1.5-1.6-2.8-1.6-4.4 0-3-1.6-5.4-4.6-5.4zM12 9.6c-2.3 0-4.2 3-4.2 6.3 0 2.1.9 3.6 4.2 3.6s4.2-1.5 4.2-3.6c0-3.3-1.9-6.3-4.2-6.3z" />
    <circle cx="10.3" cy="6.2" r=".9" fill="var(--surface)" />
    <circle cx="13.7" cy="6.2" r=".9" fill="var(--surface)" />
    <path d="M3.5 21.2c0-1 1-1.7 2.4-1.7h3.2c.9 0 1.4.6 1.4 1.2 0 .9-.8 1.8-2.6 1.8H5.2c-1 0-1.7-.5-1.7-1.3zM20.5 21.2c0-1-1-1.7-2.4-1.7h-3.2c-.9 0-1.4.6-1.4 1.2 0 .9.8 1.8 2.6 1.8h2.7c1 0 1.7-.5 1.7-1.3z" />
  </svg>;
}
