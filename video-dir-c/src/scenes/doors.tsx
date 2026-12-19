
import type { ReactNode } from "react";
import { AbsoluteFill, Img, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { Stage } from "../kit";
import { between, enter, pop, rise } from "../motion";
import { beat } from "../beat";
import { brand, mono } from "../theme";

// Direction C — Three doors. Triptych black/white; ember only in the final (Envi) panel.
// Hyper beat-locked door slams open (~3s), then editorial holds. All competitor numbers are dated in footnotes.
// "Machines free" is never stated as Envi pricing — scene 4/5 phrase it as belief: "Machines shouldn't be billed like people."

const WHITE = "#fafafa";
const BLACK = "#000000";
const MUTED = "#a3a3a3";
const EMBER_GRAD = `linear-gradient(135deg, ${brand.accentDeep} 0%, ${brand.accent} 55%, ${brand.accentSoft} 100%)`;

function Footnote({ children }: { children: ReactNode }) {
  const frame = useCurrentFrame();
  const e = enter(frame, beat(2), 16);
  return (
    <div style={{ position: "absolute", left: 56, right: 56, bottom: 34, fontSize: 25, lineHeight: 1.35, color: MUTED, fontWeight: 500, ...e }}>
      {children}
    </div>
  );
}

function Stamp({ at, children, filled = false }: { at: number; children: ReactNode; filled?: boolean }) {
  const frame = useCurrentFrame();
  const p = pop(frame, at);
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", padding: "11px 24px", borderRadius: 999,
      border: filled ? "3px solid transparent" : "3px solid rgba(250,250,250,.75)",
      background: filled ? EMBER_GRAD : "rgba(250,250,250,.06)",
      color: filled ? BLACK : WHITE, fontSize: 40, fontWeight: 700, letterSpacing: "-0.01em", whiteSpace: "nowrap", ...p,
    }}>{children}</span>
  );
}

function DoorFace({ price, priceSub, openLabel }: { price?: string; priceSub?: string; openLabel?: string }) {
  return (
    <div style={{ position: "absolute", inset: 0, background: WHITE, border: "6px solid #000", boxShadow: "0 30px 80px -20px rgba(0,0,0,.8)" }}>
      {!price && <div style={{ position: "absolute", left: 34, right: 34, top: 34, height: "34%", border: "4px solid #111", borderRadius: 6 }} />}
      {!price && <div style={{ position: "absolute", left: 34, right: 34, bottom: 34, height: "30%", border: "4px solid #111", borderRadius: 6 }} />}
      <span style={{ position: "absolute", right: 44, top: price ? "68%" : "54%", width: 36, height: 36, borderRadius: "50%", background: BLACK, border: "4px solid #000" }} />
      {price && (
        <div style={{ position: "absolute", left: 0, right: 0, top: price ? "30%" : "41%", textAlign: "center", color: BLACK }}>
          <div style={{ fontSize: 76, fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1 }}>{price}</div>
          {priceSub && <div style={{ fontSize: 40, fontWeight: 600, color: "#404040", marginTop: 6 }}>{priceSub}</div>}
        </div>
      )}
      {openLabel && (
        <div style={{ position: "absolute", left: 0, right: 0, top: "42%", textAlign: "center", color: BLACK, fontSize: 64, fontWeight: 800, letterSpacing: "-0.02em" }}>{openLabel}</div>
      )}
    </div>
  );
}

function Door({ w = 300, h = 560, slamAt = 0, openAt, price, priceSub, openLabel, emberKnob = false }: {
  w?: number; h?: number; slamAt?: number; openAt?: number; price?: string; priceSub?: string; openLabel?: string; emberKnob?: boolean;
}) {
  const frame = useCurrentFrame();
  const slam = rise(frame, slamAt, true);
  const openP = openAt !== undefined ? Math.min(1, rise(frame, openAt)) : 0;
  const opacity = Math.min(1, rise(frame, slamAt) * 1.6);
  return (
    <div style={{
      width: w, height: h, opacity, flex: "none",
      transform: `translateY(${(1 - slam) * 36}px) scale(${1.14 - 0.14 * slam})`,
      filter: slam < 0.98 ? `blur(${(1 - Math.min(1, slam)) * 12}px)` : undefined,
    }}>
      <div style={{ position: "relative", width: w, height: h, perspective: 1500 }}>
        {openAt !== undefined && (
          <div style={{ position: "absolute", inset: 0, background: EMBER_GRAD, border: "6px solid #000", opacity: Math.max(0.001, openP) }}>
            <div style={{ position: "absolute", left: "34%", right: "4%", top: "58%", textAlign: "center", color: BLACK, fontSize: 64, fontWeight: 800, letterSpacing: "-0.02em" }}>{openLabel ?? ""}</div>
          </div>
        )}
        <div style={{ position: "absolute", inset: 0, transform: `rotateY(${-66 * openP}deg)`, transformOrigin: "left center", transformStyle: "preserve-3d" }}>
          <DoorFace price={openAt !== undefined ? undefined : price} priceSub={priceSub} />
          {emberKnob && <span style={{ position: "absolute", right: 40, top: "54%", width: 36, height: 36, borderRadius: "50%", background: brand.accent, border: "4px solid #000" }} />}
        </div>
        {openP > 0.02 && (
          <AbsoluteFill style={{ background:  `linear-gradient(90deg, transparent 55%, rgba(255,155,61,${0.35 * openP}) 100%)`, pointerEvents: "none" }} />
        )}
      </div>
    </div>
  );
}

function TriptychDoor({ label, tagAt, children }: { label: string; tagAt: number; children: ReactNode }) {
  const frame = useCurrentFrame();
  const e = enter(frame, tagAt + 8, 18);
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: 300 }}>
      {children}
      <div style={{ marginTop: 22, fontSize: 44, fontWeight: 800, letterSpacing: "-0.01em", color: WHITE, textAlign: "center", ...e }}>{label}</div>
    </div>
  );
}

// ---- Scene 1: hyper open, three doors slam on beats 0, 1, 2 ----
export function HyperDoors() {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const push = 1 + 0.045 * between(frame, 0, durationInFrames, 0, 1);
  const h1 = enter(frame, 0, 26);
  const h2 = enter(frame, beat(1), 26);
  return (
    <Stage dark>
      <AbsoluteFill style={{ padding: "64px 56px 56px", transform: `scale(${push})` }}>
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: 104, fontWeight: 800, letterSpacing: "-0.035em", lineHeight: 1.02, color: WHITE, ...h1 }}>SAME TEAM.</div>
          <div style={{ fontSize: 104, fontWeight: 800, letterSpacing: "-0.035em", lineHeight: 1.02, color: WHITE, ...h2 }}>THREE DOORS.</div>
        </div>
        <div style={{ display: "flex", justifyContent: "center", gap: 36, marginTop: 34 }}>
          <TriptychDoor label="PEOPLE" tagAt={beat(0)}><Door w={300} h={580} slamAt={beat(0)} /></TriptychDoor>
          <TriptychDoor label="MACHINES" tagAt={beat(1)}><Door w={300} h={580} slamAt={beat(1)} /></TriptychDoor>
          <TriptychDoor label="AGENTS" tagAt={beat(2)}><Door w={300} h={580} slamAt={beat(2)} emberKnob /></TriptychDoor>
        </div>
      </AbsoluteFill>
    </Stage>
  );
}

// ---- Scene 2: Door one — Infisical charges every identity ----
export function InfisicalDoor() {
  const frame = useCurrentFrame();
  const kick = enter(frame, beat(0) + 6, 22);
  const price = enter(frame, beat(1), 30);
  const line1 = enter(frame, beat(2), 24);
  const line2 = enter(frame, beat(3), 24);
  return (
    <Stage dark>
      <AbsoluteFill style={{ padding: "64px 64px 164px", flexDirection: "row", alignItems: "center", gap: 52 }}>
        <Door w={380} h={670} slamAt={beat(0)} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 44, fontWeight: 700, letterSpacing: "0.06em", color: MUTED, ...kick }}>DOOR ONE — INFISICAL</div>
          <div style={{ marginTop: 18, ...price }}>
            <span style={{ fontSize: 164, fontWeight: 800, letterSpacing: "-0.04em", lineHeight: 0.95, color: WHITE }}>$20</span>
            <div style={{ fontSize: 46, fontWeight: 600, color: MUTED, marginTop: 8 }}>/ identity / month</div>
          </div>
          <div style={{ fontSize: 48, fontWeight: 600, lineHeight: 1.25, color: WHITE, marginTop: 26, ...line1 }}>Every identity pays.</div>
          <div style={{ fontSize: 44, fontWeight: 500, lineHeight: 1.3, color: MUTED, marginTop: 14, ...line2 }}>Pro, billed annually — $23 monthly.<br />Human or machine: same identity.</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 14, marginTop: 26 }}>
            <Stamp at={beat(3)}>PEOPLE</Stamp>
            <Stamp at={beat(4)}>MACHINES</Stamp>
            <Stamp at={beat(5)}>AGENTS</Stamp>
          </div>
        </div>
      </AbsoluteFill>
      <Footnote>Infisical Secrets Pro: $20/identity/month annual, $23 monthly; an identity is any authenticating principal, human or machine. Infisical pricing page, read 2026-12-15.</Footnote>
    </Stage>
  );
}

// ---- Scene 3: Door two — Doppler charges every seat (agents free, in its own words) ----
export function DopplerDoor() {
  const frame = useCurrentFrame();
  const kick = enter(frame, beat(0) + 6, 22);
  const price = enter(frame, beat(1), 30);
  const line1 = enter(frame, beat(2), 24);
  const line2 = enter(frame, beat(3), 24);
  return (
    <Stage dark>
      <AbsoluteFill style={{ padding: "64px 64px 164px", flexDirection: "row", alignItems: "center", gap: 52 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 44, fontWeight: 700, letterSpacing: "0.06em", color: MUTED, ...kick }}>DOOR TWO — DOPPLER</div>
          <div style={{ marginTop: 18, ...price }}>
            <span style={{ fontSize: 164, fontWeight: 800, letterSpacing: "-0.04em", lineHeight: 0.95, color: WHITE }}>$21</span>
            <div style={{ fontSize: 46, fontWeight: 600, color: MUTED, marginTop: 8 }}>/ seat / month · Team</div>
          </div>
          <div style={{ fontSize: 48, fontWeight: 600, lineHeight: 1.25, color: WHITE, marginTop: 26, ...line1 }}>People pay per seat.</div>
          <div style={{ fontSize: 44, fontWeight: 500, lineHeight: 1.3, color: MUTED, marginTop: 14, ...line2 }}>Agents ride free — “No Agent Fees”,<br />in Doppler’s own words.</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 14, marginTop: 26 }}>
            <Stamp at={beat(3)}>CUSTOM ROLES +$9</Stamp>
            <Stamp at={beat(4)}>GROUPS +$9</Stamp>
            <Stamp at={beat(5)}>SYNCS +$9</Stamp>
          </div>
          <div style={{ fontSize: 40, fontWeight: 500, color: MUTED, marginTop: 16, ...line2 }}>Add-ons are per seat, too.</div>
        </div>
        <Door w={380} h={670} slamAt={beat(0)} />
      </AbsoluteFill>
      <Footnote>Doppler Team $21/user/month; custom roles, user groups and integration syncs +$9/seat/month each. Doppler pricing page, read 2026-12-15.</Footnote>
    </Stage>
  );
}

// ---- Scene 4: Door three — Envi. Ember appears here, and only here. Belief phrasing, not a pricing claim. ----
export function EnviDoor() {
  const frame = useCurrentFrame();
  const l1 = enter(frame, beat(0), 26);
  const l2 = enter(frame, beat(1), 26);
  const proof = enter(frame, beat(4), 24);
  const cmd = enter(frame, beat(5), 20);
  return (
    <Stage dark>
      <AbsoluteFill style={{ padding: "64px 72px 56px", alignItems: "center" }}>
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: 68, fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1.08, color: WHITE, ...l1 }}>Machines shouldn’t</div>
          <div style={{ fontSize: 68, fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1.08, color: WHITE, ...l2 }}>be billed like people.</div>
        </div>
        <div style={{ marginTop: 34 }}>
          <Door w={330} h={440} slamAt={beat(0)} openAt={beat(2)} openLabel="OPEN" emberKnob />
        </div>
        <div style={{ marginTop: 28, textAlign: "center", fontSize: 44, fontWeight: 550, lineHeight: 1.3, color: WHITE, maxWidth: 920, ...proof }}>
          Secrets encrypted, scoped, and audited —<br />hosted, or on your own infrastructure.
        </div>
        <div style={{ marginTop: 20, display: "inline-flex", alignItems: "center", gap: 16, padding: "16px 30px", borderRadius: 14, background: "#141414", border: "2px solid #2b2b2b", fontFamily: mono, fontSize: 40, color: WHITE, ...cmd }}>
          envi run -- npm start
        </div>
      </AbsoluteFill>
    </Stage>
  );
}

// ---- Scene 5: manifesto finale — the three doors again, third one open (ember). Ending is the concept's final state. ----
export function ManifestoDoors() {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const push = 1 + 0.04 * between(frame, 0, durationInFrames, 0, 1);
  const head = enter(frame, beat(0), 26);
  const line = enter(frame, beat(4), 24);
  const logo = enter(frame, beat(5), 20);
  return (
    <Stage dark>
      <AbsoluteFill style={{ padding: "44px 56px 122px", alignItems: "center", transform: `scale(${push})` }}>
        <div style={{ fontSize: 76, fontWeight: 800, letterSpacing: "-0.032em", lineHeight: 1.05, color: WHITE, textAlign: "center", ...head }}>
          People. Machines. Agents.
        </div>
        <div style={{ display: "flex", justifyContent: "center", gap: 36, marginTop: 48 }}>
          <TriptychDoor label="PEOPLE" tagAt={beat(0)}><Door w={300} h={360} slamAt={beat(0)} price="$20" priceSub="/ identity" /></TriptychDoor>
          <TriptychDoor label="MACHINES" tagAt={beat(1)}><Door w={300} h={360} slamAt={beat(1)} price="$21" priceSub="/ seat" /></TriptychDoor>
          <TriptychDoor label="AGENTS" tagAt={beat(2)}><Door w={300} h={360} slamAt={beat(2)} openAt={beat(3)} openLabel="OPEN" emberKnob /></TriptychDoor>
        </div>
        <div style={{ marginTop: 26, fontSize: 46, whiteSpace: "nowrap", fontWeight: 700, letterSpacing: "-0.02em", color: WHITE, textAlign: "center", ...line }}>
          Machines shouldn’t be billed like people.
        </div>
        <div style={{ marginTop: 18, display: "flex", alignItems: "center", gap: 18, ...logo }}>
          <Img src={staticFile("envi-icon.png")} style={{ width: 56, height: 56, borderRadius: 14 }} />
          <span style={{ fontSize: 48, fontWeight: 800, letterSpacing: "-0.02em", color: WHITE }}>envi</span>
          <span style={{ fontSize: 44, fontWeight: 500, color: MUTED }}>· envisecrets.com</span>
        </div>
      </AbsoluteFill>
      <Footnote>Door prices summarised: Infisical $20/identity/month (annual Pro) and Doppler $21/seat/month (Team), read 2026-12-15.</Footnote>
    </Stage>
  );
}
