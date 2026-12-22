import { describe, expect, test } from "bun:test";
import { securityHeaders } from "./security-headers";

describe("security headers", () => {
  const rules = securityHeaders();
  const forSource = (source: string) =>
    Object.fromEntries((rules.find((r) => r.source === source)?.headers ?? []).map((h) => [h.key, h.value]));

  test("every page gets the baseline browser protections", () => {
    const headers = forSource("/:path*");
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(headers["X-Frame-Options"]).toBe("DENY");
    expect(headers["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["Strict-Transport-Security"]).toContain("max-age=31536000");
    expect(headers["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
    expect(headers["Content-Security-Policy"]).toContain("object-src 'none'");
    expect(headers["Permissions-Policy"]).toContain("camera=()");
  });

  test("api replies are never stored by a cache", () => {
    expect(forSource("/api/:path*")["Cache-Control"]).toBe("no-store");
  });
});
