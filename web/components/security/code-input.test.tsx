import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import CodeInput, { insertCodeDigits, normalizeCodeDigits } from "./code-input";

const noop = () => {};

describe("normalizeCodeDigits", () => {
  test("full-width digits become ASCII", () => {
    expect(normalizeCodeDigits("\uFF11\uFF12\uFF13\uFF14\uFF15\uFF16")).toBe("123456");
  });
  test("Arabic-Indic digits become ASCII", () => {
    expect(normalizeCodeDigits("\u0661\u0662\u0663\u0664\u0665\u0666")).toBe("123456");
  });
  test("Eastern Arabic digits become ASCII", () => {
    expect(normalizeCodeDigits("\u06F1\u06F2\u06F3\u06F4\u06F5\u06F6")).toBe("123456");
  });
  test("range edges map to 0 and 9", () => {
    expect(normalizeCodeDigits("\u0660\u06F9")).toBe("09");
  });
  test("emoji and letters alone normalise to empty (never a deletion)", () => {
    expect(normalizeCodeDigits("\u{1F44B}\u{1F3FE}")).toBe("");
    expect(normalizeCodeDigits("abcdef")).toBe("");
    expect(normalizeCodeDigits("")).toBe("");
  });
  test("mixed input keeps only the digits, mapped", () => {
    expect(normalizeCodeDigits("a1\uFF12\u0663\u06F4 \u{1F44B}b")).toBe("1234");
  });
});

describe("insertCodeDigits", () => {
  test("'12' with '34' pasted at box 2 becomes '1234'", () => {
    expect(insertCodeDigits("12", 2, "34")).toBe("1234");
  });
  test("inserting at 0 splices in, replacing the digits it covers", () => {
    expect(insertCodeDigits("123456", 0, "99")).toBe("993456");
    expect(insertCodeDigits("123456", 0, "9")).toBe("923456");
  });
  test("inserting in the middle replaces covered digits and shifts nothing else", () => {
    expect(insertCodeDigits("1234", 1, "99")).toBe("1994");
  });
  test("inserting a full code into an empty value fills it", () => {
    expect(insertCodeDigits("", 0, "123456")).toBe("123456");
  });
});

describe("CodeInput aria", () => {
  test("clean state: group label, digit labels, no error wiring", () => {
    const html = renderToStaticMarkup(<CodeInput value="12" onChange={noop} autoFocus={false} />);
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="Six-digit code"');
    expect(html).toContain('aria-label="Digit 1"');
    expect(html).toContain('aria-label="Digit 6"');
    expect(html.includes("aria-describedby")).toBe(false);
    expect(html.includes('aria-invalid="true"')).toBe(false);
  });
  test("clean state: first box is the one-time-code autofill target", () => {
    const html = renderToStaticMarkup(<CodeInput value="" onChange={noop} autoFocus={false} />);
    expect(html).toContain('autoComplete="one-time-code"');
    expect(html.split('autoComplete="off"').length - 1).toBe(5);
    expect(html).toContain('inputMode="numeric"');
  });
  test("invalid state: every box points at the error and is aria-invalid", () => {
    const html = renderToStaticMarkup(<CodeInput value="123456" onChange={noop} autoFocus={false} invalid errorId="code-error" />);
    expect(html.split('aria-describedby="code-error"').length - 1).toBe(6);
    expect(html.split('aria-invalid="true"').length - 1).toBe(6);
  });
  test("invalid without an errorId still marks boxes invalid but adds no describedby", () => {
    const html = renderToStaticMarkup(<CodeInput value="" onChange={noop} autoFocus={false} invalid />);
    expect(html).toContain('aria-invalid="true"');
    expect(html.includes("aria-describedby")).toBe(false);
  });
});
