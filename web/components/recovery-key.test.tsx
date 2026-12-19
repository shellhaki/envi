import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import RecoveryKey from "./recovery-key";

const noop = () => {};
const secret = "wxyz-1234-abcd";

describe("RecoveryKey accessible name", () => {
  test("the group has a generic label, never the secret", () => {
    const html = renderToStaticMarkup(<RecoveryKey value={secret} onDone={noop} />);
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="Recovery key"');
    expect(html.includes('aria-label="' + secret + '"')).toBe(false);
    expect(/aria-label="[^"]*wxyz/.test(html)).toBe(false);
  });
  test("the secret is not in any attribute and never appears as one joined string", () => {
    const html = renderToStaticMarkup(<RecoveryKey value={secret} onDone={noop} />);
    expect(html.includes('="' + secret + '"')).toBe(false);
    expect(html.includes(secret)).toBe(false);
  });
  test("a custom label (temporary password) stays generic too", () => {
    const html = renderToStaticMarkup(<RecoveryKey value={secret} onDone={noop} label="Temporary password" intro={<p>temp</p>} />);
    expect(html).toContain('aria-label="Temporary password"');
    expect(/aria-label="[^"]*wxyz/.test(html)).toBe(false);
  });
});

describe("RecoveryKey perceivable groups", () => {
  test("each group is perceivable text with a spoken dash between groups", () => {
    const html = renderToStaticMarkup(<RecoveryKey value={secret} onDone={noop} />);
    expect(html).toContain("<code>wxyz</code>");
    expect(html).toContain("<code>1234</code>");
    expect(html).toContain("<code>abcd</code>");
    expect(html.split('class="sr-only">-</span>').length - 1).toBe(2);
  });
  test("a single-group key has no dash separators and no Download button", () => {
    const html = renderToStaticMarkup(<RecoveryKey value="onlyone" onDone={noop} />);
    expect(html).toContain("<code>onlyone</code>");
    expect(html.includes('class="sr-only"')).toBe(false);
    expect(html.includes("Download")).toBe(false);
    expect(html).toContain("Copy");
  });
  test("continue stays disabled until the saved box is ticked", () => {
    const html = renderToStaticMarkup(<RecoveryKey value={secret} onDone={noop} />);
    expect(html).toContain("I saved my recovery key somewhere safe");
    expect(html).toContain("disabled");
    expect(html).toContain(">Continue<");
  });
});
