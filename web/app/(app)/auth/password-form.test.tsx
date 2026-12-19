import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import PasswordForm from "./password-form";

function markup() {
  const stub = { push() {}, refresh() {}, back() {}, forward() {}, replace() {}, prefetch() {} };
  return renderToStaticMarkup(
    <AppRouterContext.Provider value={stub as never}>
      <PasswordForm />
    </AppRouterContext.Provider>,
  );
}

describe("password form (initial render)", () => {
  test("labels email and password fields with the right types and autocomplete", () => {
    const html = markup();
    expect(/<label>Email address<input/.test(html)).toBe(true);
    expect(html).toContain('type="email"');
    expect(html).toContain('autoComplete="username"');
    expect(/<label>Password<input/.test(html)).toBe(true);
    expect(html).toContain('type="password"');
    expect(html).toContain('autoComplete="current-password"');
  });
  test("offers sign-in, enabled", () => {
    const html = markup();
    expect(html).toContain(">Sign in<");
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
