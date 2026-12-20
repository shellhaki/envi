import { FileText, Mail, MessageSquare, NotebookText, StickyNote, TerminalSquare } from "@/components/icons";

// Where a team's secrets end up without Envi. Each tile floats at a spot on the
// section (left and top in percent) with a label saying what is leaking there.
const PLACES = [
  { icon: <MessageSquare />, name: "Team chat", tag: "sk_live_51H…", x: 9, y: 16 },
  { icon: <Mail />, name: "Email", tag: "Fwd: prod keys", x: 80, y: 12 },
  { icon: <FileText />, name: ".env", tag: "4 copies", x: 3, y: 52 },
  { icon: <TerminalSquare />, name: "Shell history", tag: "export DB_PASS=…", x: 86, y: 68 },
  { icon: <StickyNote />, name: "Sticky note", tag: "admin / hunter2", x: 22, y: 80 },
  { icon: <NotebookText />, name: "Team wiki", tag: "API keys (old)", x: 72, y: 82 },
];

const FACTS = [
  "A key pasted in chat stays in its history for years.",
  "Every copy of .env is one more place it can leak.",
  "Nobody can say who changed production, or when.",
];

// A faint curve from a tile part of the way toward the heading, in the SVG's 1200 x 640 box.
function arc(x: number, y: number) {
  const [sx, sy] = [x * 12 + 32, y * 6.4 + 32];
  const [ex, ey] = [sx + (600 - sx) * .3, sy + (320 - sy) * .3];
  const bend = x < 50 ? -70 : 70;
  return `M ${sx} ${sy} Q ${(sx + ex) / 2 + bend} ${(sy + ey) / 2 - Math.abs(bend)} ${ex} ${ey}`;
}

// Arc paths are fixed per tile; compute them once at module load instead of
// rebuilding the same strings on every render.
const ARCS = PLACES.map((p) => arc(p.x, p.y));

export default function Scattered() {
  return (
    <section className="lp-scatter" aria-labelledby="scatter-title">
      <svg className="lp-scatter-lines" viewBox="0 0 1200 640" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="scatter-fade" x1="0" x2="1">
            <stop offset="0" stopColor="currentColor" stopOpacity="0" />
            <stop offset=".5" stopColor="currentColor" stopOpacity=".7" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        {PLACES.map((p, i) => <path key={p.name} d={ARCS[i]} />)}
      </svg>

      <ul className="lp-scatter-tiles" aria-label="Places secrets end up">
        {PLACES.map((p, i) => (
          <li key={p.name} className={p.x > 50 ? "right" : undefined} style={{ left: `${p.x}%`, top: `${p.y}%`, animationDelay: `${i * -1.1}s` }}>
            <span className="lp-scatter-icon">{p.icon}<i aria-hidden="true" /></span>
            <span className="lp-scatter-name">{p.name}</span>
            <span className="lp-scatter-tag">{p.tag}</span>
          </li>
        ))}
      </ul>

      <div className="lp-scatter-copy">
        <h2 id="scatter-title">Right now, your secrets<br />are <mark className="hl">everywhere</mark>.</h2>
        <ul className="lp-scatter-facts">{FACTS.map((f) => <li key={f}>{f}</li>)}</ul>
        <p className="lp-scatter-answer">Envi keeps them in one place: encrypted, versioned, and only for the people who need them.</p>
      </div>
    </section>
  );
}
