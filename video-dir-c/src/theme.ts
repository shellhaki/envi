import { loadFont as loadInter } from "@remotion/google-fonts/Inter";
import { loadFont as loadMono } from "@remotion/google-fonts/JetBrainsMono";

// Brand tokens from web/app/(app)/globals.css :root (read 2026-12-15):
// bg #fafafa, text #000, accent ember #ff9b3d, gradient #ff5a1f -> #ffc07a, true neutrals, Inter.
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
  surface: "#ffffff",
  surface2: "#f5f5f5",
  muted: "#737373",
  faint: "#a3a3a3",
  line: "#e8e8e8",
};

export const stage = {
  background: brand.night,
  text: brand.paper,
  pattern: "none" as "none" | "dots" | "grid" | "lines",
  glow: false,
  grain: 0,
};

export const sans = loadInter("normal", { weights: ["400", "500", "600", "700", "800"], subsets: ["latin"] }).fontFamily;
export const mono = loadMono("normal", { weights: ["400", "600", "700"], subsets: ["latin"] }).fontFamily;
