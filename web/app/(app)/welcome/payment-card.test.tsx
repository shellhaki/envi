import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PaymentCardBody } from "./payment-card";
import SkipButton from "./skip-button";

const noop = () => {};

describe("welcome payment card", () => {
  test("a free plan is offered the first month with an enabled button", () => {
    const html = renderToStaticMarkup(
      <PaymentCardBody plan="free" status="" periodEnd={null} busy={false} error="" onAdd={noop} />,
    );
    expect(html).toContain("First month free");
    expect(html).toContain("Add a payment method");
    expect(html).toContain("Nothing is charged today");
    expect(html.includes("disabled")).toBe(false);
  });

  test("a busy checkout disables the button and says so", () => {
    const html = renderToStaticMarkup(
      <PaymentCardBody plan="free" status="" periodEnd={null} busy={true} error="" onAdd={noop} />,
    );
    expect(html).toContain("disabled");
    expect(html).toContain("Working…");
  });

  test("a checkout error is shown above the button", () => {
    const html = renderToStaticMarkup(
      <PaymentCardBody plan="free" status="" periodEnd={null} busy={false} error="Card declined" onAdd={noop} />,
    );
    expect(html).toContain("Card declined");
    expect(html).toContain("Add a payment method");
  });

  test("a trialing subscription shows the trial, not the button", () => {
    const html = renderToStaticMarkup(
      <PaymentCardBody plan="team" status="trialing" periodEnd="2026-08-13T12:00:00Z" busy={false} error="" onAdd={noop} />,
    );
    expect(html).toContain("trial runs");
    expect(html).toContain("August 13");
    expect(html).toContain("Manage billing");
    expect(html.includes("Add a payment method")).toBe(false);
  });

  test("an active Team subscription shows status, not the button", () => {
    const html = renderToStaticMarkup(
      <PaymentCardBody plan="team" status="active" periodEnd={null} busy={false} error="" onAdd={noop} />,
    );
    expect(html).toContain("on Team");
    expect(html.includes("Add a payment method")).toBe(false);
  });
});

describe("welcome skip", () => {
  test("skip is offered and enabled", () => {
    const stub = { push() {}, refresh() {}, back() {}, forward() {}, replace() {}, prefetch() {} };
    const html = renderToStaticMarkup(
      <AppRouterContext.Provider value={stub as never}>
        <SkipButton />
      </AppRouterContext.Provider>,
    );
    expect(html).toContain("Skip for now");
    expect(html.includes("disabled")).toBe(false);
  });
});
