import { loadFont as loadInter } from "@remotion/google-fonts/Inter";
import { loadFont as loadMono } from "@remotion/google-fonts/JetBrainsMono";

// Envi brand tokens, from web/app/(app)/globals.css :root (see STORYBOARD.md sources).
export const brand = {
  name: "Envi",
  url: "envisecrets.com",
  logo: "envi-icon.png",
  accent: "#FF9B3D",
  ink: "#000000",
  paper: "#FAFAFA",
  night: "#000000",
  muted: "#6B6B6B",
  line: "#E3E3E3",
};

export const emberGradient = "linear-gradient(90deg, #FF5A1F 0%, #FF9B3D 55%, #FFC07A 100%)";
export const emberDots = ["#FF5A1F", "#FF9B3D", "#FFC07A"];

export const stage = {
  background: brand.paper,
  text: brand.ink,
  pattern: "none" as "none" | "dots" | "grid" | "lines",
  glow: false,
  grain: 0,
};

export const sans = loadInter("normal", { weights: ["400", "500", "600", "700", "800"], subsets: ["latin"] }).fontFamily;
export const mono = loadMono("normal", { weights: ["400", "600", "700"], subsets: ["latin"] }).fontFamily;
