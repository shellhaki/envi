import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import Loader from "./loader";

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
