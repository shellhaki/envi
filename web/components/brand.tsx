import Link from "next/link";

// One inline SVG instead of the light/dark PNG pair: with priority both PNGs
// (~30K each) were preloaded although CSS shows only one. The wordmark shapes
// take currentColor, so the same mark follows the theme with no second image
// and nothing to preload in either header. Geometry and dot colours are
// sampled from the PNGs (1238x404, x-height 219 units, dots #ff6a27/#ff953b/#ffb567).
// `priority` is kept in the props for existing call sites; an inline SVG
// needs no preload, so it no longer changes anything.
export default function Brand({ priority = false }: { priority?: boolean }) {
  void priority;
  return <Link className="brand" href="/" aria-label="Envi home">
    <svg className="brand-logo" viewBox="0 0 1238 404" width={124} height={42} aria-hidden="true" focusable="false">
      <BrandMark />
      <text x={443} y={333} fill="currentColor" fontSize={400} fontWeight={700} textLength={662} lengthAdjust="spacingAndGlyphs">env</text>
      <rect x={1141} y={114} width={70} height={219} fill="currentColor" />
      <circle cx={1176} cy={55} r={33} fill="currentColor" />
    </svg>
  </Link>;
}

export function BrandMark() {
  return (
    <>
      <rect x={25} y={114} width={325} height={88} rx={44} fill="currentColor" />
      <circle cx={70} cy={288} r={45} fill="#ff6a27" />
      <circle cx={188} cy={288} r={45} fill="#ff953b" />
      <circle cx={306} cy={288} r={45} fill="#ffb567" />
    </>
  );
}
