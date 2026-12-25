"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { siAndroid, siApple, siLinux } from "simple-icons";
import CopyCommand from "@/app/(app)/auth/copy-command";
import { DEVICE_NAMES, DEVICES, type Device } from "@/lib/devices";
import { AUTHENTICATOR_URL, INSTALL_AUTHENTICATOR, INSTALL_AUTHENTICATOR_WINDOWS } from "@/lib/site";

const FILE = "https://install.envisecrets.com/authenticator";
const WINDOWS = "M2 2h9.4v9.4H2zM12.6 2H22v9.4h-9.4zM2 12.6h9.4V22H2zM12.6 12.6H22V22h-9.4z";
const ICONS: Record<Device, string> = { mac: siApple.path, windows: WINDOWS, linux: siLinux.path, android: siAndroid.path, iphone: siApple.path };

const GET: Record<Device, ReactNode> = {
  mac: <>
    <p><strong>Recommended:</strong> paste this in Terminal. It installs the app and opens it.</p>
    <CopyCommand command={INSTALL_AUTHENTICATOR} />
    <Files files={[["Download .dmg", "mac"]]}>
      Apple hasn’t checked the app yet, so macOS stops a copy that came from a browser. To allow it, open System Settings, then Privacy &amp; Security, and press Open Anyway.
    </Files>
  </>,
  windows: <>
    <p><strong>Recommended:</strong> paste this in PowerShell. It installs the app and opens it.</p>
    <CopyCommand command={INSTALL_AUTHENTICATOR_WINDOWS} />
    <Files files={[["Download .exe", "windows"]]}>
      Microsoft doesn’t know the app yet, so Windows warns about a copy that came from a browser. To allow it, press More info, then Run anyway.
    </Files>
  </>,
  linux: <>
    <p><strong>Recommended:</strong> paste this in a terminal. It picks the right package for your system.</p>
    <CopyCommand command={INSTALL_AUTHENTICATOR} />
    <Files files={[["Download .deb", "deb"], [".rpm", "rpm"], [".AppImage", "appimage"]]}>For 64-bit Intel and AMD computers, on Ubuntu 24.04, Debian 13 or newer.</Files>
  </>,
  android: <>
    <a className="button accent large" href={`${FILE}/android`}>Download for Android</a>
    <p>Open the file when it is there. Android asks once if your browser may install apps. It isn’t in the Play Store yet.</p>
  </>,
  iphone: <>
    <a className="button accent large" href={AUTHENTICATOR_URL}>Open the web app</a>
    <ol>
      <li>Open it in Safari.</li>
      <li>Tap Share, then Add to Home Screen.</li>
      <li>Open it from there and sign in.</li>
    </ol>
  </>,
};

function Files({ files, children }: { files: [string, string][]; children: ReactNode }) {
  return <>
    <div className="files">{files.map(([label, file], i) => <a key={file} className={`button ${i ? "ghost" : "secondary"} large`} href={`${FILE}/${file}`}>{label}</a>)}</div>
    <p className="small">{children}</p>
  </>;
}

const onHash = (tell: () => void) => {
  window.addEventListener("hashchange", tell);
  return () => window.removeEventListener("hashchange", tell);
};

/** Starts on the visitor's own system and shows how to get the app there. The others are one press away. */
export default function DevicePicker({ found, previews, code }: { found: Device | null; previews: Record<Device, ReactNode>; code: ReactNode }) {
  // The choice lives in the address, so it can be shared.
  const asked = useSyncExternalStore(onHash, () => window.location.hash.slice(1), () => "");
  // An iPad says it is a Mac, but no Mac has a touch screen.
  const touch = useSyncExternalStore(onHash, () => navigator.maxTouchPoints > 1, () => false);
  const own = found === "mac" && touch ? "iphone" : found;
  const device = DEVICES.find((d) => d === asked) ?? own ?? "mac";

  const choose = (next: Device) => {
    // Going back leaves the page, not the choice.
    window.history.replaceState(null, "", `#${next}`);
    window.dispatchEvent(new Event("hashchange"));
  };
  const phone = device === "android" || device === "iphone";
  const ownPhone = own === "android" || own === "iphone";

  return <div className="picker" id="get">
    <div className="picker-tabs" role="group" aria-label="Choose your device">
      {DEVICES.map((d) => <button key={d} type="button" aria-pressed={d === device} onClick={() => choose(d)}>
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={ICONS[d]} /></svg>{DEVICE_NAMES[d]}
      </button>)}
    </div>
    <div className="picker-get" aria-live="polite" key={device}>
      <h2 className="sr-only">Get it for {DEVICE_NAMES[device]}</h2>
      <div className="picker-how">{GET[device]}</div>
      {phone && !ownPhone && <figure className="picker-code">{code}<figcaption>Scan to open this page on your phone</figcaption></figure>}
    </div>
    <p className="picker-web">{device === "iphone" ? "It works without a connection too." : <>Nothing to install: <a href={AUTHENTICATOR_URL}>use it in your browser</a></>}</p>
    <div className={`picker-stage ${phone ? "phone" : "computer"}`} aria-hidden="true">
      {previews[device]}
    </div>
  </div>;
}
