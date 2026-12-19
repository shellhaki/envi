import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import Greeting, { msUntilNextPeriod, period, rotationEnabled } from "./greeting";

const HOUR = 3_600_000;

// Local-time constructors: msUntilNextPeriod works in the visitor's local
// timezone (setHours/setDate), so expectations are wall-clock based and hold
// in any zone. 2026-06-15 has no DST transition in any zone.
function at(day: number, hour: number, minute = 0, second = 0) {
  return new Date(2026, 5, day, hour, minute, second, 0);
}

describe("period", () => {
  test("05:00-11:59 is morning, 04:59 and 17:00 are evening", () => {
    expect(period(4)).toBe("evening");
    expect(period(5)).toBe("morning");
    expect(period(11)).toBe("morning");
    expect(period(12)).toBe("afternoon");
    expect(period(16)).toBe("afternoon");
    expect(period(17)).toBe("evening");
    expect(period(0)).toBe("evening");
    expect(period(23)).toBe("evening");
  });
});

describe("msUntilNextPeriod", () => {
  test("04:59 arms the 05:00 boundary one minute out", () => {
    expect(msUntilNextPeriod(at(15, 4, 59))).toBe(60_000);
    expect(msUntilNextPeriod(at(15, 4, 59, 59))).toBe(1_000);
  });

  test("exactly 05:00 arms the 12:00 boundary, 7 hours out", () => {
    expect(msUntilNextPeriod(at(15, 5))).toBe(7 * HOUR);
    expect(msUntilNextPeriod(at(15, 11, 59))).toBe(60_000);
  });

  test("exactly 12:00 arms the 17:00 boundary, 5 hours out", () => {
    expect(msUntilNextPeriod(at(15, 12))).toBe(5 * HOUR);
    expect(msUntilNextPeriod(at(15, 16, 59))).toBe(60_000);
  });

  test("exactly 17:00 and later roll over to next-day 05:00", () => {
    expect(msUntilNextPeriod(at(15, 17))).toBe(12 * HOUR);
    expect(msUntilNextPeriod(at(15, 23, 30))).toBe((5.5) * HOUR);
    const target = new Date(at(15, 23, 30).getTime() + msUntilNextPeriod(at(15, 23, 30)));
    expect(target.getDate()).toBe(16);
    expect(target.getHours()).toBe(5);
    expect(target.getMinutes()).toBe(0);
    expect(target.getSeconds()).toBe(0);
  });

  test("lands at next local 05:00 on DST transition days (US and EU 2026)", () => {
    // US spring-forward / fall-back and EU spring-forward / fall-back days.
    // In zones where a date is not a transition day this still verifies the
    // next-day 05:00 wall-clock landing; on transition days the millisecond
    // span is 11h or 13h rather than 12h, which Date arithmetic handles.
    const transitionDays = [
      new Date(2026, 2, 8, 18, 0, 0, 0),
      new Date(2026, 10, 1, 18, 0, 0, 0),
      new Date(2026, 2, 29, 18, 0, 0, 0),
      new Date(2026, 9, 25, 18, 0, 0, 0),
    ];
    for (const now of transitionDays) {
      const target = new Date(now.getTime() + msUntilNextPeriod(now));
      expect(msUntilNextPeriod(now)).toBeGreaterThan(0);
      expect(target.getDate()).toBe(now.getDate() + 1);
      expect(target.getHours()).toBe(5);
      expect(target.getMinutes()).toBe(0);
      expect(target.getSeconds()).toBe(0);
    }
  });
});

describe("rotationEnabled (reduced-motion / visibility gating)", () => {
  test("reduced motion stops the rotation even while visible", () => {
    expect(rotationEnabled(true, true)).toBe(false);
  });

  test("hidden or offscreen stops the rotation", () => {
    expect(rotationEnabled(false, false)).toBe(false);
    expect(rotationEnabled(true, false)).toBe(false);
  });

  test("rotates only when motion is allowed and the caption is active", () => {
    expect(rotationEnabled(false, true)).toBe(true);
  });
});

describe("Greeting (server snapshot)", () => {
  test("renders the period-neutral heading with the visitor name", () => {
    const html = renderToStaticMarkup(<Greeting name="Ada" />);
    expect(html).toContain("Hello");
    expect(html).toContain("Ada");
  });
});
