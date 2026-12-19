import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import AuthForm from "./auth-form";

function markup() {
  const stub = { push() {}, refresh() {}, back() {}, forward() {}, replace() {}, prefetch() {} };
  return renderToStaticMarkup(
    <AppRouterContext.Provider value={stub as never}>
      <AuthForm />
    </AppRouterContext.Provider>,
  );
}

describe("auth form (initial email step)", () => {
  test("labels the email field and sets its type and autocomplete", () => {
    const html = markup();
    expect(html).toContain("Email address");
    expect(html).toContain('type="email"');
    expect(html).toContain('autoComplete="email"');
    expect(html).toContain('placeholder="you@company.com"');
  });
  test("the label wraps the input (implicit association)", () => {
    expect(/<label>Email address<input/.test(markup())).toBe(true);
  });
  test("offers to send a login code, enabled", () => {
    const html = markup();
    expect(html).toContain("Send login code");
    expect(html.includes("disabled")).toBe(false);
  });
  test("no error region and no error wiring initially", () => {
    const html = markup();
    expect(html.includes('id="auth-error"')).toBe(false);
    expect(html.includes('role="alert"')).toBe(false);
    expect(html.includes("aria-describedby")).toBe(false);
    expect(html.includes('aria-invalid="true"')).toBe(false);
  });
});
