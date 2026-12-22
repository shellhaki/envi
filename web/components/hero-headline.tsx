// Static headline: only the first line is rendered. The previous version
// auto-rotated five claims every 2.6s with no pause/stop control, while
// screen readers were locked to the first line (WCAG 2.2.2).
export default function HeroHeadline() {
  return (
    <h1 className="lp-rotator"><span><mark className="hl">Secrets</mark> your<br />agent can use.<br />Never see in chat.</span></h1>
  );
}
