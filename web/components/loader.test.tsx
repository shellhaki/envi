import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import Loader from "./loader";
import { claimSheetGeneration, isCurrentSheetGeneration } from "./sheet";
import { LEAVE_MS, leave } from "../lib/sheet";

describe("loader", () => {
  test("announces the wait to screen readers", () => {
    const html = renderToStaticMarkup(<Loader label="Loading API keys" />);
    expect(html).toContain('role="status"');
    expect(html).toContain("Loading API keys");
  });

  test("draws the mark: one bar, three dots", () => {
    const html = renderToStaticMarkup(<Loader label="Loading" />);
    expect(html.match(/<rect/g)?.length).toBe(1);
    expect(html.match(/<circle/g)?.length).toBe(3);
  });

  test("gives every instance its own gradient", () => {
    const html = renderToStaticMarkup(<><Loader label="One" /><Loader label="Two" /></>);
    const ids = [...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeGreaterThan(0);
  });
});

describe("sheet generation guard", () => {
  test("a newly claimed generation is current until the next sheet claims one", () => {
    const first = claimSheetGeneration();
    expect(isCurrentSheetGeneration(first)).toBe(true);
    const second = claimSheetGeneration();
    expect(isCurrentSheetGeneration(first)).toBe(false);
    expect(isCurrentSheetGeneration(second)).toBe(true);
    expect(second).toBeGreaterThan(first);
  });
});

describe("leave", () => {
  function stubLeaveEnv(backdrop: unknown, reducedMotion: boolean) {
    const g = globalThis as { document?: unknown; matchMedia?: unknown };
    g.document = { querySelector: () => backdrop };
    g.matchMedia = () => ({ matches: reducedMotion });
    return () => { delete g.document; delete g.matchMedia; };
  }

  test("schedules the close after the leave animation", async () => {
    const added: string[] = [];
    const backdrop = { classList: { add: (name: string) => { added.push(name); } } };
    const restore = stubLeaveEnv(backdrop, false);
    let calls = 0;
    try {
      leave(() => { calls++; })();
      expect(added).toEqual(["leaving"]);
      expect(calls).toBe(0);
      await new Promise((resolve) => setTimeout(resolve, LEAVE_MS + 30));
      expect(calls).toBe(1);
    } finally { restore(); }
  });

  test("closes immediately when there is no backdrop to animate", () => {
    const restore = stubLeaveEnv(null, false);
    let calls = 0;
    try {
      leave(() => { calls++; })();
      expect(calls).toBe(1);
    } finally { restore(); }
  });

  test("closes immediately under reduced motion", () => {
    const added: string[] = [];
    const backdrop = { classList: { add: (name: string) => { added.push(name); } } };
    const restore = stubLeaveEnv(backdrop, true);
    let calls = 0;
    try {
      leave(() => { calls++; })();
      expect(calls).toBe(1);
      expect(added).toEqual([]);
    } finally { restore(); }
  });
});
