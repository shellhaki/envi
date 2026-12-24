import EmberWaves from "./ember-waves";

// The ember strands behind a product window: an animated canvas over the same picture as a still SVG.
export default function Strands() {
  return <>
    <EmberWaves />
    <svg className="dp-strands" viewBox="0 0 1200 440" preserveAspectRatio="none" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="ember-strands" x2="0" y2="1">
          <stop stopColor="var(--accent-soft)" />
          <stop offset=".45" stopColor="var(--accent)" />
          <stop offset="1" stopColor="var(--accent-deep)" />
        </linearGradient>
      </defs>
      <g stroke="url(#ember-strands)" strokeWidth="2" strokeLinecap="round" strokeDasharray=".1 5">
        {Array.from({ length: 58 }, (_, i) => (
          <path key={i} d={`M-10 ${25 + i * 6} C170 ${5 + i * 2} 200 ${310 - i * 3} 420 310 S740 420 890 235 S1070 ${15 + i * 6} 1210 ${78 + i * 4}`} />
        ))}
      </g>
    </svg>
  </>;
}
