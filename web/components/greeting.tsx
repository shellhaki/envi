"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

type Period = "morning" | "afternoon" | "evening";

// [language, morning, afternoon, evening]. English leads so the first thing
// anyone reads is plain; the rest rotate in the decorative caption only.
const GREETINGS: [string, string, string, string][] = [
  ["English", "Good morning", "Good afternoon", "Good evening"],
  ["Yorùbá", "Ẹ káàárọ̀", "Ẹ káàsán", "Ẹ kú ìrọ̀lẹ́"],
  ["Igbo", "Ụtụtụ ọma", "Ehihie ọma", "Mgbede ọma"],
  ["Hausa", "Barka da safiya", "Barka da rana", "Barka da yamma"],
  ["Edo", "Ob'owie", "Ob'avan", "Ob'ota"],
  ["Français", "Bonjour", "Bon après-midi", "Bonsoir"],
  ["Kiswahili", "Habari za asubuhi", "Habari za mchana", "Habari za jioni"],
  ["Twi", "Maakye", "Maaha", "Maadwo"],
  ["Español", "Buenos días", "Buenas tardes", "Buenas noches"],
  ["Português", "Bom dia", "Boa tarde", "Boa noite"],
  ["Deutsch", "Guten Morgen", "Guten Tag", "Guten Abend"],
  ["日本語", "おはようございます", "こんにちは", "こんばんは"],
];
const GREETING_COLUMN: Record<Period, 1 | 2 | 3> = { morning: 1, afternoon: 2, evening: 3 };
const HOLD_MS = 3200;

// The decorative rotation runs only while it is onscreen/visible and the
// visitor has not asked for reduced motion.
export function rotationEnabled(reducedMotion: boolean, active: boolean) {
  return !reducedMotion && active;
}

export function period(hour: number): Period {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "afternoon";
  return "evening";
}

// The hour comes from the visitor's clock, which the server can't know. The
// server snapshot is null, so the <h1> gates on the client hour: until it is
// known the heading uses the period-neutral "Hello" rather than guessing a
// period the visitor may never be in (no wrong-period flash for
// afternoon/evening visitors), and on the client the first render already
// carries the local period. Instead of polling every minute forever, one
// timeout is armed for the next period boundary (05:00 / 12:00 / 17:00) and
// re-armed after each firing, so an idle tab does no timer work at all.
export function msUntilNextPeriod(now: Date) {
  for (const hour of [5, 12, 17]) {
    const boundary = new Date(now);
    boundary.setHours(hour, 0, 0, 0);
    if (boundary.getTime() > now.getTime()) return boundary.getTime() - now.getTime();
  }
  const next = new Date(now);
  next.setDate(next.getDate() + 1);
  next.setHours(5, 0, 0, 0);
  return next.getTime() - now.getTime();
}
function subscribe(onChange: () => void) {
  let timer: ReturnType<typeof setTimeout>;
  const schedule = () => {
    timer = setTimeout(() => {
      onChange();
      schedule();
    }, msUntilNextPeriod(new Date()));
  };
  schedule();
  return () => clearTimeout(timer);
}
const clientHour = () => new Date().getHours();
const serverHour = () => null;

// Reduced-motion preference as an external store (same pattern as the hour):
// enabling it live stops the rotation without the extra render a
// state-initialising effect used to cause on mount.
function subscribeReducedMotion(onChange: () => void) {
  const query = window.matchMedia("(prefers-reduced-motion: reduce)");
  if (typeof query.addEventListener === "function") {
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }
  query.addListener(onChange);
  return () => query.removeListener(onChange);
}
const clientReducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const serverReducedMotion = () => false;

/**
 * Decorative rotating caption. It owns the rotation tick so the heading
 * (and the visitor's name) does not re-render every HOLD_MS, and the
 * interval is torn down entirely while the caption is offscreen or the
 * tab is hidden -- an unseen rotation neither re-renders nor repaints.
 */
function GreetingCaption({ column, reducedMotion }: { column: 1 | 2 | 3 | null; reducedMotion: boolean }) {
  const [tick, setTick] = useState(0);
  const [active, setActive] = useState(true);
  const captionRef = useRef<HTMLParagraphElement | null>(null);

  useEffect(() => {
    let intersecting = true;
    const sync = () => setActive(intersecting && !document.hidden);
    const onVisibility = () => sync();
    document.addEventListener("visibilitychange", onVisibility);
    let observer: IntersectionObserver | undefined;
    if (captionRef.current && typeof IntersectionObserver === "function") {
      observer = new IntersectionObserver(([entry]) => {
        intersecting = entry.isIntersecting;
        sync();
      });
      observer.observe(captionRef.current);
    }
    sync();
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      observer?.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!rotationEnabled(reducedMotion, active)) return;
    const id = setInterval(() => setTick((t) => t + 1), HOLD_MS);
    return () => clearInterval(id);
  }, [reducedMotion, active]);

  const index = tick % GREETINGS.length;
  const [language] = GREETINGS[index];
  const localized = column === null ? null : GREETINGS[index][column];

  return (
    <p ref={captionRef} aria-hidden="true"><span key={index} className="greeting-lang">{language}</span>{index > 0 && localized !== null && <> · {localized}</>}</p>
  );
}

/**
 * Stable English heading ("Good evening, {name}") that never rotates, so
 * sighted and screen-reader users get the same page title (WCAG 2.2.2).
 * The multilingual rotation is purely decorative: an aria-hidden caption
 * under the heading, the same treatment hero-headline.tsx took.
 */
export default function Greeting({ name }: { name: string }) {
  const hour = useSyncExternalStore(subscribe, clientHour, serverHour);
  const reducedMotion = useSyncExternalStore(subscribeReducedMotion, clientReducedMotion, serverReducedMotion);

  const currentPeriod = hour === null ? null : period(hour);
  const column = currentPeriod === null ? null : GREETING_COLUMN[currentPeriod];
  const english = column === null ? "Hello" : GREETINGS[0][column];

  return (
    <div className="greeting">
      <h1><span>{english}, <b>{name}</b></span></h1>
      <GreetingCaption column={column} reducedMotion={reducedMotion} />
    </div>
  );
}
