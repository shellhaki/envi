// Direction B — "One .env file, sealed" (STORYBOARD.md).
// One continuous camera glide down a single giant .env file, registered as five scenes that
// share one world: flat list -> regroup -> sections -> values seal into ember dots -> final state.
// Off-white stage, black Inter type; monospace only for the .env lines and the real CLI command.
// Ember is reserved for the hidden-value dots (the logo's dots) and section bars.

import { AbsoluteFill, Img, interpolateColors, staticFile, useCurrentFrame } from "remotion";
import { between } from "../motion";
import { beat } from "../beat";
import { brand, emberDots, emberGradient, mono, sans } from "../theme";

const PANEL_H = 460;
const TOP = 150;
const FLAT_LL = 72;
const GROUP_LL = 80;
const HEADER_H = 132;
const SECTION_GAP = 48;
const DOTS = 12;

type Section = { name: string; keys: string[] };
const SECTIONS: Section[] = [
  { name: "Database", keys: ["DATABASE_URL", "REDIS_URL", "DB_PASSWORD", "DB_POOL_SIZE"] },
  { name: "Auth", keys: ["SESSION_SECRET", "JWT_SIGNING_KEY", "ENVI_TOKEN", "OAUTH_CLIENT_SECRET"] },
  { name: "Mail", keys: ["SMTP_HOST", "SMTP_PASSWORD", "FROM_ADDRESS", "MAIL_API_KEY"] },
  { name: "Storage", keys: ["S3_BUCKET", "S3_ACCESS_KEY", "S3_SECRET_KEY", "CDN_SIGNING_KEY"] },
  { name: "Billing", keys: ["STRIPE_SECRET_KEY", "WEBHOOK_SECRET", "PRICING_API_KEY", "INVOICE_SIGNING_KEY"] },
  { name: "App", keys: ["PUBLIC_URL", "FEATURE_FLAG_KEY", "ANALYTICS_KEY", "SENTRY_DSN"] },
];

type EnvLine = { key: string; section: number; groupedIndex: number; flatY: number; groupedY: number; headerY: number };

// Flat order follows grouped order: lines only ever move down into their section gap,
// so no two lines cross through each other while regrouping.
const FLAT_ORDER = Array.from({ length: 24 }, (_, i) => i);

const LINES: EnvLine[] = [];
const HEADERS: { name: string; y: number; firstIndex: number }[] = [];
{
  let groupedY = TOP;
  let g = 0;
  SECTIONS.forEach((sec, si) => {
    const headerY = groupedY;
    HEADERS.push({ name: sec.name, y: headerY, firstIndex: g });
    groupedY += HEADER_H;
    sec.keys.forEach((key) => {
      LINES.push({ key, section: si, groupedIndex: g, flatY: 0, groupedY, headerY });
      groupedY += GROUP_LL;
      g += 1;
    });
    groupedY += SECTION_GAP;
  });
  FLAT_ORDER.forEach((lineIdx, flatIdx) => {
    LINES[lineIdx].flatY = TOP + flatIdx * FLAT_LL;
  });
}
const GROUPED_BOTTOM = LINES[LINES.length - 1].groupedY + GROUP_LL;
const GROUPED_TOP = HEADERS[0].y;

const CAM_SEGMENTS: [number, number, number][] = [
  [beat(0), beat(8), 170],
  [beat(8), beat(16), 470],
  [beat(16), beat(24), 500],
  [beat(24), beat(32), 470],
  [beat(32), beat(36), 90],
];

const cameraY = (abs: number) => CAM_SEGMENTS.reduce((sum, [from, to, delta]) => sum + between(abs, from, to, 0, delta), 0);
const SEAL_START = beat(24);
// The seal front travels with the camera viewport, so the sealing is always on screen.
const SEAL_END = SEAL_START + (GROUPED_BOTTOM - GROUPED_TOP) * 0.09;

function FileWorld({ from }: { from: number }) {
  const local = useCurrentFrame();
  const abs = from + local;
  const camY = cameraY(abs);
  const sweepY = GROUPED_TOP + Math.max(0, Math.min(GROUPED_BOTTOM - GROUPED_TOP, (abs - SEAL_START) / 0.09));
  const sweepOpacity = between(abs, SEAL_START - 18, SEAL_START + 18, 0, 1) * (1 - between(abs, SEAL_END - 12, SEAL_END + 30, 0, 1));

  return (
    <AbsoluteFill style={{ background: brand.paper, color: brand.ink, fontFamily: sans, overflow: "hidden" }}>
      <div style={{ position: "absolute", inset: 0, transform: "translateY(" + -camY + "px)" }}>
        <div style={{ position: "absolute", top: 44, left: 56, right: 56, display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
          <span style={{ fontSize: 52, fontWeight: 800, letterSpacing: "-0.02em" }}>.env</span>
          <span style={{ fontSize: 34, fontWeight: 600, color: brand.muted }}>prod</span>
        </div>
        <div style={{ position: "absolute", top: 124, left: 56, right: 56, height: 3, background: brand.ink }} />

        {HEADERS.map((h, i) => {
          const start = beat(13) + h.firstIndex * 10;
          const p = between(abs, start, start + 40, 0, 1);
          if (p <= 0) return null;
          return (
            <div key={h.name} style={{ position: "absolute", top: h.y + 26, left: 56, display: "flex", alignItems: "center", gap: 22, opacity: p, transform: "translateY(" + (1 - p) * -18 + "px)" }}>
              <span style={{ width: 12, height: 58, borderRadius: 6, background: emberGradient }} />
              <span style={{ fontSize: 54, fontWeight: 800, letterSpacing: "0.04em", textTransform: "uppercase" }}>{h.name}</span>
              <span style={{ fontSize: 36, fontWeight: 600, color: brand.muted }}>{i + 1}/6</span>
            </div>
          );
        })}

        {LINES.map((l) => {
          // Simultaneous move: flat and grouped order are the same, so interpolated positions
          // stay monotonic and no line ever crosses another.
          const g = between(abs, beat(9), beat(16) + 36, 0, 1);
          const y = l.flatY + (l.groupedY - l.flatY) * g;
          const sealStart = SEAL_START + (l.groupedY - GROUPED_TOP) * 0.09;
          const seal = between(abs, sealStart, sealStart + 56, 0, 1);
          const drift = Math.sin(g * Math.PI) * 18 + ((l.groupedIndex * 5) % 3 - 1) * 20 * (1 - g);
          const screenY = y - camY;
          const fadeEdge = (1 - between(screenY, 1310, 1445, 0, 1)) * (0.2 + 0.8 * between(screenY, -70, 14, 0, 1));
          return (
            <div key={l.key} style={{ position: "absolute", top: y, left: 56, right: 40, display: "flex", alignItems: "baseline", fontFamily: mono, fontSize: 40, fontWeight: 600, whiteSpace: "nowrap", opacity: fadeEdge, transform: "translateX(" + drift + "px)" }}>
              <span>{l.key}</span>
              <span style={{ color: brand.muted }}>=</span>
              <span style={{ position: "relative", width: 300, height: 48 }}>
                <span style={{ position: "absolute", left: 0, top: 0, opacity: 1 - seal, color: "#3d3d3d" }}>{"\u2022".repeat(DOTS)}</span>
                <span style={{ position: "absolute", left: 0, top: 0, opacity: seal, transform: "scale(" + (0.7 + seal * 0.3) + ")", transformOrigin: "left center", display: "inline-block" }}>
                  {Array.from({ length: DOTS }, (_, i) => (
                    <span key={i} style={{ color: emberDots[i % emberDots.length] }}>{"\u2022"}</span>
                  ))}
                </span>
              </span>
            </div>
          );
        })}

        {sweepOpacity > 0.01 && (
          <div style={{ position: "absolute", top: sweepY, left: 48, right: 48, height: 6, borderRadius: 3, background: emberGradient, opacity: sweepOpacity * 0.9 }} />
        )}
      </div>
    </AbsoluteFill>
  );
}

export const FlatScene = ({ from }: { from: number }) => <FileWorld from={from} />;
export const RegroupScene = ({ from }: { from: number }) => <FileWorld from={from} />;
export const SectionsScene = ({ from }: { from: number }) => <FileWorld from={from} />;
export const SealScene = ({ from }: { from: number }) => <FileWorld from={from} />;
export const FinalScene = ({ from }: { from: number }) => <FileWorld from={from} />;

const STARTS = [beat(0), beat(8), beat(16), beat(24), beat(32)];
const END = beat(36);

const CAPTIONS: { kicker: string; headline: string[]; footnote: string; command?: string }[] = [
  {
    kicker: ".env \u00B7 before",
    headline: ["30+ secrets.", "One flat list."],
    footnote: "Flat lists past ~30 secrets are a top user-reported pain. Research notes, 2026-12-15.",
  },
  {
    kicker: ".env \u00B7 regrouped",
    headline: ["Same file.", "Grouped by job."],
    footnote: "dev \u00B7 staging \u00B7 prod kept as separate sets of secrets. Envi README.",
  },
  {
    kicker: ".env \u00B7 scannable",
    headline: ["Spaced into sections", "you can scan."],
    footnote: "Scoped access \u2014 read, write or manage, per environment. Envi README.",
  },
  {
    kicker: ".env \u00B7 sealed",
    headline: ["Sealed before it", "touches Postgres."],
    footnote: "AES-256-GCM at rest, including version history. Envi README.",
    command: "envi run -- npm start",
  },
  {
    kicker: "Envi \u00B7 a belief",
    headline: ["Machines shouldn't", "be billed like people."],
    footnote: "For contrast: Infisical bills every identity; Doppler charges per seat + $9/seat add-ons. Prices checked 2026-12-15.",
  },
];

export function CaptionOverlay() {
  const abs = useCurrentFrame();
  const panelBg = interpolateColors(abs, [beat(32), beat(32) + 20], [brand.paper, "#000000"]);
  const ink = interpolateColors(abs, [beat(32), beat(32) + 20], ["#000000", "#FFFFFF"]);
  const muted = interpolateColors(abs, [beat(32), beat(32) + 20], ["#5c5c5c", "#A8A8A8"]);

  return (
    <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: PANEL_H, background: panelBg, borderTop: "3px solid " + ink, padding: "44px 56px 40px", overflow: "hidden", fontFamily: sans }}>
      {CAPTIONS.map((c, i) => {
        const start = STARTS[i];
        const end = i + 1 < STARTS.length ? STARTS[i + 1] : END;
        const enter = between(abs, start, start + 16, 0, 1);
        const exit = end >= END ? 0 : between(abs, end - 10, end, 0, 1);
        const opacity = enter * (1 - exit);
        if (opacity <= 0.02 || abs < start - 2 || abs > end + 2) return null;
        const isFinal = i === CAPTIONS.length - 1;
        const size = isFinal ? 76 : 88;
        return (
          <div key={c.kicker} style={{ position: "absolute", left: 56, right: 56, top: 44, opacity, transform: "translateY(" + ((1 - enter) * 40 - exit * 26) + "px)", color: ink }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 24 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
                <span style={{ display: "inline-flex", gap: 7 }}>
                  {emberDots.map((d, k) => <span key={k} style={{ width: 15, height: 15, borderRadius: "50%", background: d }} />)}
                </span>
                <span style={{ fontSize: 36, fontWeight: 700, letterSpacing: "0.16em", textTransform: "uppercase" }}>{c.kicker}</span>
              </div>
              {c.command && (
                <span style={{ fontFamily: mono, fontSize: 36, fontWeight: 600, background: "#000000", color: "#FFFFFF", padding: "12px 22px", borderRadius: 12, whiteSpace: "nowrap" }}>{c.command}</span>
              )}
              {isFinal && <span style={{ fontSize: 34, fontWeight: 600, color: muted }}>envisecrets.com</span>}
            </div>
            <div style={{ display: "flex", gap: 36, marginTop: 30, alignItems: "flex-start" }}>
              {isFinal && <Img src={staticFile(brand.logo)} style={{ width: 132, height: 132, borderRadius: 18, flexShrink: 0 }} />}
              <div>
                <div style={{ fontSize: size, fontWeight: 800, lineHeight: 1.02, letterSpacing: "-0.03em" }}>
                  {c.headline.map((line) => <div key={line}>{line}</div>)}
                </div>
                <div style={{ fontSize: 29, lineHeight: 1.28, color: muted, marginTop: 22, maxWidth: 920 }}>{c.footnote}</div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}