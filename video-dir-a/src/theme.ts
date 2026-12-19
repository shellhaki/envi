import { loadFont as loadInter } from "@remotion/google-fonts/Inter";

// Brand tokens from web/app/(app)/globals.css :root -- bg #fafafa, text #000,
// accent ember #ff9b3d, gradient #ff5a1f -> #ffc07a, Inter. Direction A stage: true black.
export const brand = {
  name: "Envi",
  url: "envisecrets.com",
  logo: "envi-icon.png",
  accent: "#ff9b3d",
  accentDeep: "#ff5a1f",
  accentSoft: "#ffc07a",
  ink: "#000000",
  paper: "#fafafa",
  night: "#000000",
  muted: "#a3a3a3",
  line: "#262626",
};

export const stage = {
  background: brand.night,
  text: "#ffffff",
  pattern: "none" as "none" | "dots" | "grid" | "lines",
  glow: false,
  grain: 0,
};

export const sans = loadInter("normal", { weights: ["500", "600", "700", "800", "900"], subsets: ["latin"] }).fontFamily;
// Direction A has no .env lines or commands, so no monospace is loaded or used on screen.
export const mono = sans;
