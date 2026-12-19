
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from "remotion";
import { between } from "../motion";
import { Stage } from "../kit";
import { beats } from "../beat";
import { brand } from "../theme";

// Direction A: The Bill. True black, huge white Inter, mechanical snaps on the beat grid.
// Ember appears ONLY in the halt stamp and the final line. No texture, no glow.
// Facts: Infisical Pro $20/identity/mo (annual, identity = human or machine) and
// Doppler Team $21/user/mo + $9/seat add-ons, both pricing pages read 2026-12-15.
// Example-team arithmetic is labelled as an example. "Machines free" is never claimed:
// it is staged as a belief / question (see halt scene footnote).

const WHITE = "#ffffff";
const GRAY = "#a3a3a3";
const DIM = "#9a9a9a";
const ROW_BG = "#0d0d0d";
const ROW_LINE = "#2b2b2b";
const EMBER_GRAD = "linear-gradient(90deg, #ff5a1f, #ff9b3d 55%, #ffc07a)";

// snap: mechanical entrance -- fast slide with a hard stop, no overshoot.
function snap(frame: number, at: number, dist = 56, dur = 14) {
  const p = between(frame, at, at + dur, 0, 1);
  return { opacity: p, transform: `translateY(${Math.round((1 - p) * dist)}px)` };
}
function snapX(frame: number, at: number, dist = 90, dur = 16) {
  const p = between(frame, at, at + dur, 0, 1);
  return { opacity: p, transform: `translateX(${Math.round((1 - p) * dist)}px)` };
}
// stepCounter ticks fast after each segment start, then holds dead.
function stepCounter(frame: number, segs: { at: number; to: number }[], tick = 30) {
  let from = 0;
  let value = 0;
  for (const seg of segs) {
    if (frame < seg.at) break;
    value = Math.round(from + (seg.to - from) * between(frame, seg.at, seg.at + tick, 0, 1));
    from = seg.to;
  }
  return value;
}

function Header({ label, frame }: { label: string; frame: number }) {
  const p = snap(frame, 0, 24, 12);
  return (
    <div style={{ position: "absolute", top: 64, left: 72, right: 72, display: "flex", alignItems: "center", justifyContent: "space-between", ...p }}>
      <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
        <Img src={staticFile("envi-icon.png")} style={{ width: 60, height: 60, objectFit: "contain" }} />
        <span style={{ fontSize: 38, fontWeight: 700, letterSpacing: "-0.02em", color: WHITE }}>envi</span>
      </div>
      <span style={{ fontSize: 34, fontWeight: 600, letterSpacing: "0.14em", color: GRAY }}>{label}</span>
    </div>
  );
}

function Footnote({ children, frame, at = 0 }: { children: string; frame: number; at?: number }) {
  const p = snap(frame, at, 16, 10);
  return (
    <div style={{ position: "absolute", left: 72, right: 72, bottom: 56, fontSize: 29, lineHeight: 1.4, fontWeight: 500, color: DIM, ...p }}>
      {children}
    </div>
  );
}

function PriceRow({ label, price, frame, at, dim = false }: { label: string; price: string; frame: number; at: number; dim?: boolean }) {
  const p = snapX(frame, at);
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", background: ROW_BG, border: `2px solid ${ROW_LINE}`, borderRadius: 20, padding: "38px 40px", ...p }}>
      <span style={{ fontSize: 52, fontWeight: 600, letterSpacing: "-0.02em", color: dim ? DIM : WHITE }}>{label}</span>
      <span style={{ fontSize: 60, fontWeight: 800, letterSpacing: "-0.03em", color: dim ? DIM : WHITE }}>{price}</span>
    </div>
  );
}

// ---- Scene 1: the question -------------------------------------------------
export function Question() {
  const frame = useCurrentFrame();
  const lines: { text: string; at: number; size?: number; color?: string }[] = [
    { text: "Why does", at: 6 },
    { text: "adding a", at: 24 },
    { text: "MACHINE", at: 42, size: 182 },
    { text: "raise your", at: 62 },
    { text: "secrets bill?", at: 80 },
  ];
  const chips = ["CI JOB", "SERVER", "AGENT"];
  return (
    <Stage dark>
      <Header label="THE SECRETS BILL" frame={frame} />
      <AbsoluteFill style={{ padding: "340px 72px 0", justifyContent: "flex-start" }}>
        <div>
          {lines.map((l) => (
            <div key={l.text} style={{ fontSize: l.size ?? 134, fontWeight: 800, lineHeight: 1.02, letterSpacing: "-0.04em", color: l.color ?? WHITE, whiteSpace: "nowrap", ...snap(frame, l.at, 64, 14) }}>
              {l.text}
            </div>
          ))}
        </div>
        <div style={{ marginTop: 96, fontSize: 50, lineHeight: 1.3, fontWeight: 500, color: GRAY, maxWidth: 860, ...snap(frame, beats(3), 40, 14) }}>
          A machine authenticates. Then it gets counted.
        </div>
        <div style={{ display: "flex", gap: 20, marginTop: 72 }}>
          {chips.map((chip, i) => (
            <span key={chip} style={{ display: "inline-block", fontSize: 40, fontWeight: 700, letterSpacing: "0.06em", color: WHITE, border: `3px solid ${WHITE}`, borderRadius: 999, padding: "16px 32px", ...snap(frame, beats(3) + i * 18, 36, 12) }}>
              {chip}
            </span>
          ))}
        </div>
      </AbsoluteFill>
      <Footnote frame={frame} at={beats(4)}>Team counts ahead are illustrative — the rates are not.</Footnote>
    </Stage>
  );
}

// ---- Scene 2: the runaway meter (Infisical) ---------------------------------
export function Meter() {
  const frame = useCurrentFrame();
  const rows = [
    { label: "People", count: "× 10", at: beats(1) },
    { label: "CI jobs", count: "× 20", at: beats(3) },
    { label: "Servers", count: "× 12", at: beats(5) },
    { label: "AI agents", count: "× 8", at: beats(7) },
  ];
  const dollars = stepCounter(frame, [
    { at: beats(1), to: 200 },
    { at: beats(3), to: 600 },
    { at: beats(5), to: 840 },
    { at: beats(7), to: 1000 },
  ]);
  const identities = stepCounter(frame, [
    { at: beats(1), to: 10 },
    { at: beats(3), to: 30 },
    { at: beats(5), to: 42 },
    { at: beats(7), to: 50 },
  ]);
  return (
    <Stage dark>
      <Header label="PER IDENTITY" frame={frame} />
      <AbsoluteFill style={{ padding: "232px 72px 0" }}>
        <div style={{ ...snap(frame, 4, 40, 12) }}>
          <div style={{ fontSize: 96, fontWeight: 800, letterSpacing: "-0.04em", color: WHITE }}>Infisical <span style={{ color: GRAY, fontWeight: 600, fontSize: 52 }}>Pro</span></div>
          <div style={{ fontSize: 44, fontWeight: 500, color: GRAY, marginTop: 10 }}>$20 per identity / month, annual</div>
        </div>

        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", marginTop: 72, borderTop: `3px solid ${ROW_LINE}`, paddingTop: 44 }}>
          <div>
            <div style={{ fontSize: 36, fontWeight: 600, letterSpacing: "0.12em", color: GRAY }}>EXAMPLE TEAM</div>
            <div style={{ fontSize: 172, fontWeight: 900, letterSpacing: "-0.05em", lineHeight: 1, color: WHITE, fontVariantNumeric: "tabular-nums" }}>
              ${dollars.toLocaleString("en-US")}<span style={{ fontSize: 58, fontWeight: 600, color: GRAY }}>/mo</span>
            </div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 36, fontWeight: 600, letterSpacing: "0.12em", color: GRAY }}>IDENTITIES</div>
            <div style={{ fontSize: 92, fontWeight: 800, letterSpacing: "-0.04em", lineHeight: 1.1, color: WHITE, fontVariantNumeric: "tabular-nums" }}>{identities}</div>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 22, marginTop: 64 }}>
          {rows.map((r) => <PriceRow key={r.label} label={r.label} price={r.count} frame={frame} at={r.at} />)}
        </div>
        <div style={{ marginTop: 36, fontSize: 54, lineHeight: 1.3, fontWeight: 700, color: WHITE, ...snap(frame, beats(9), 36, 14) }}>
          Every identity authenticates.<br />Every identity pays.
        </div>
      </AbsoluteFill>
      <Footnote frame={frame} at={beats(8)}>Infisical pricing page, read 2026-12-15: $20/identity/mo (annual); an identity is any authenticating principal, human or machine. Team counts are an example.</Footnote>
    </Stage>
  );
}

// ---- Scene 3: seats + add-ons (Doppler) --------------------------------------
export function Seats() {
  const frame = useCurrentFrame();
  const rows = [
    { label: "Team seat", price: "$21", at: beats(1) },
    { label: "+ custom roles", price: "+$9", at: beats(2) },
    { label: "+ user groups", price: "+$9", at: beats(3) },
    { label: "+ integration syncs", price: "+$9", at: beats(4) },
  ];
  const total = stepCounter(frame, [
    { at: beats(1), to: 210 },
    { at: beats(2), to: 300 },
    { at: beats(3), to: 390 },
    { at: beats(4), to: 480 },
  ], 24);
  return (
    <Stage dark>
      <Header label="PER SEAT + ADD-ONS" frame={frame} />
      <AbsoluteFill style={{ padding: "232px 72px 0" }}>
        <div style={{ ...snap(frame, 4, 40, 12) }}>
          <div style={{ fontSize: 96, fontWeight: 800, letterSpacing: "-0.04em", color: WHITE }}>Doppler <span style={{ color: GRAY, fontWeight: 600, fontSize: 52 }}>Team</span></div>
          <div style={{ fontSize: 44, fontWeight: 500, color: GRAY, marginTop: 10 }}>$21 per user / month · add-ons per seat</div>
        </div>

        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", marginTop: 64, borderTop: `3px solid ${ROW_LINE}`, paddingTop: 40 }}>
          <div style={{ fontSize: 36, fontWeight: 600, letterSpacing: "0.12em", color: GRAY }}>10-SEAT EXAMPLE</div>
          <div style={{ fontSize: 140, fontWeight: 900, letterSpacing: "-0.05em", lineHeight: 1, color: WHITE, fontVariantNumeric: "tabular-nums" }}>
            ${total.toLocaleString("en-US")}<span style={{ fontSize: 50, fontWeight: 600, color: GRAY }}>/mo</span>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 18, marginTop: 48 }}>
          {rows.map((r) => <PriceRow key={r.label} label={r.label} price={r.price} frame={frame} at={r.at} />)}
        </div>

        <div style={{ marginTop: 48, fontSize: 44, lineHeight: 1.35, fontWeight: 500, color: GRAY, ...snap(frame, beats(5), 36, 14) }}>
          Doppler markets no agent fees — the meter still runs on seats, then add-ons on seats.
        </div>
        <div style={{ marginTop: 28, fontSize: 52, lineHeight: 1.25, fontWeight: 700, color: WHITE, whiteSpace: "nowrap", ...snap(frame, beats(6), 36, 14) }}>
          Seats first. Add-ons on top.
        </div>
      </AbsoluteFill>
      <Footnote frame={frame} at={beats(6)}>Doppler pricing page, read 2026-12-15: Team $21/user/mo; custom roles, user groups and integration syncs +$9/seat/mo each. Totals are a 10-seat example.</Footnote>
    </Stage>
  );
}

// ---- Scene 4: the halt -- belief, stated as a question ------------------------
export function Halt() {
  const frame = useCurrentFrame();
  const haltAt = beats(2);
  const fill = between(frame, 0, haltAt, 0, 82);
  const shake = frame >= haltAt && frame < haltAt + 12 ? (frame % 3 === 0 ? 7 : -7) : 0;
  const stampP = between(frame, beats(3), beats(3) + 10, 0, 1);
  const lines = [
    { text: "Machines", at: 6 },
    { text: "shouldn’t be", at: 24 },
    { text: "billed", at: 42 },
    { text: "like people.", at: 60 },
  ];
  return (
    <Stage dark>
      <Header label="THE ANSWER" frame={frame} />
      <AbsoluteFill style={{ padding: "300px 72px 0" }}>
        <div>
          {lines.map((l) => (
            <div key={l.text} style={{ fontSize: 148, fontWeight: 800, lineHeight: 1.04, letterSpacing: "-0.04em", color: WHITE, whiteSpace: "nowrap", ...snap(frame, l.at, 60, 13) }}>
              {l.text}
            </div>
          ))}
        </div>

        <div style={{ marginTop: 84, ...snap(frame, beats(2), 30, 12), transform: `translateX(${shake}px)` }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 36, fontWeight: 600, letterSpacing: "0.12em", color: GRAY }}>
            <span>THE METER</span><span>STOPPED</span>
          </div>
          <div style={{ height: 34, borderRadius: 999, background: ROW_LINE, marginTop: 18, overflow: "hidden" }}>
            <div style={{ width: `${fill}%`, height: "100%", background: WHITE }} />
          </div>
          <div style={{ display: "flex", gap: 16, marginTop: 36 }}>
            {["CI JOB", "SERVER", "AGENT"].map((t) => (
              <span key={t} style={{ fontSize: 40, fontWeight: 700, letterSpacing: "0.05em", color: DIM, border: `3px solid ${ROW_LINE}`, borderRadius: 999, padding: "14px 28px" }}>{t}</span>
            ))}
            <span style={{ fontSize: 40, fontWeight: 600, color: GRAY, alignSelf: "center" }}>— not people</span>
          </div>
        </div>
      </AbsoluteFill>

      <div style={{ position: "absolute", right: 72, bottom: 300, opacity: stampP, transform: `rotate(-7deg) scale(${1.35 - stampP * 0.35})` }}>
        <span style={{ display: "inline-block", fontSize: 62, fontWeight: 900, letterSpacing: "0.02em", color: brand.accent, border: `7px solid ${brand.accent}`, borderRadius: 18, padding: "18px 34px", background: "rgba(0,0,0,0.55)" }}>
          BILL PEOPLE —<br />NOT MACHINES?
        </span>
      </div>
      <Footnote frame={frame} at={beats(4)}>Stated as a belief, as a question — not presented as Envi’s live pricing.</Footnote>
    </Stage>
  );
}

// ---- Scene 5: Envi -- the concept’s final state --------------------------------
export function EnviFinal() {
  const frame = useCurrentFrame();
  return (
    <Stage dark>
      <AbsoluteFill style={{ alignItems: "center", paddingTop: 360 }}>
        <div style={{ ...snap(frame, beats(0), 70, 18) }}>
          <Img src={staticFile("envi-icon.png")} style={{ width: 330, height: 330, objectFit: "contain" }} />
        </div>
        <div style={{ marginTop: 40, textAlign: "center" }}>
          <div style={{ fontSize: 106, fontWeight: 800, letterSpacing: "-0.04em", color: WHITE, lineHeight: 1.08, ...snap(frame, beats(1), 50, 14) }}>Secrets, encrypted.</div>
          <div style={{ fontSize: 106, fontWeight: 800, letterSpacing: "-0.04em", color: WHITE, lineHeight: 1.08, ...snap(frame, beats(1) + 18, 50, 14) }}>Scoped. Audited.</div>
        </div>
        <div style={{ marginTop: 44, fontSize: 47, lineHeight: 1.35, fontWeight: 500, color: GRAY, textAlign: "center", maxWidth: 880, ...snap(frame, beats(2), 40, 14) }}>
          Hosted — or run entirely on your own infrastructure.
        </div>
        <div style={{
          marginTop: 110, fontSize: 64, fontWeight: 800, letterSpacing: "-0.02em", textAlign: "center", maxWidth: 920, lineHeight: 1.2,
          backgroundImage: EMBER_GRAD, WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent",
          ...snap(frame, beats(4), 44, 14),
        }}>
          Should a machine cost like a person?
        </div>
        <div style={{ marginTop: 40, fontSize: 42, fontWeight: 600, letterSpacing: "0.06em", color: GRAY, ...snap(frame, beats(5), 30, 12) }}>
          {brand.url}
        </div>
      </AbsoluteFill>
      <Footnote frame={frame} at={beats(5)}>Competitor prices: Infisical and Doppler pricing pages, read 2026-12-15.</Footnote>
    </Stage>
  );
}
