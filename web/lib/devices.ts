// The systems Envi Authenticator runs on, and which one someone is using.
export const DEVICES = ["mac", "windows", "linux", "android", "iphone"] as const;
export type Device = (typeof DEVICES)[number];

export const DEVICE_NAMES: Record<Device, string> = { mac: "Mac", windows: "Windows", linux: "Linux", android: "Android", iphone: "iPhone" };

/** `null` when it is none of them, or can't be told. */
export function deviceFrom(userAgent: string): Device | null {
  if (/iPhone|iPad|iPod/.test(userAgent)) return "iphone";
  // Android says Linux too, so it is asked first.
  if (/Android/.test(userAgent)) return "android";
  if (/Windows/.test(userAgent)) return "windows";
  if (/Macintosh/.test(userAgent)) return "mac";
  // ChromeOS can't install these packages by default.
  if (/Linux|X11/.test(userAgent) && !/CrOS/.test(userAgent)) return "linux";
  return null;
}
