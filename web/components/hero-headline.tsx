// Static headline: only the first line is rendered. The previous version
// auto-rotated five claims every 2.6s with no pause/stop control, while
// screen readers were locked to the first line (WCAG 2.2.2).
export default function HeroHeadline() {
  return (
    <h1 className="lp-rotator"><span>One home for <br />your team&apos;s <mark className="hl">secrets</mark></span></h1>
  );
}
