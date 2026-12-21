import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Challenge, Verification } from "./verification";

for (const authenticator of [true, false]) {
  test(`${authenticator ? "Authenticator" : "Email"} dialog has six digits and the correct fallback`, () => {
    const html = renderToStaticMarkup(
      <Verification title="Verify" email="user@example.com" authenticator={authenticator} busy={false} cancel={() => {}}>
        <Challenge value="" change={() => {}} busy={false} authenticator={authenticator} error=""/>
      </Verification>,
    );
    expect(html).toContain('aria-labelledby="verify-title"');
    expect(html.match(/<input/g)?.length).toBe(6);
    expect(html.includes("Use a recovery key")).toBe(authenticator);
  });
}
