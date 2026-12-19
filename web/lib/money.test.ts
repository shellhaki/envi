import { describe, expect, test } from "bun:test";
import { money } from "./money";

describe("money", () => {
  test("formats USD and NGN integer minor units", () => {
    expect(money(10000, "USD")).toBe("$100.00");
    expect(money(5, "NGN")).toBe("₦0.05");
    expect(money(123456789, "NGN")).toBe("₦1,234,567.89");
    expect(money(0, "NGN")).toBe("₦0.00");
  });

  test("normalizes currency case", () => {
    expect(money(10000, "ngn")).toBe("₦100.00");
    expect(money(10000, "usd")).toBe("$100.00");
  });

  test("returns null for unknown or missing currency instead of a wrong symbol", () => {
    expect(money(10000, "EUR")).toBeNull();
    expect(money(10000, "")).toBeNull();
    expect(money(10000)).toBeNull();
    expect(money(10000, undefined)).toBeNull();
  });

  test("returns null for float, negative, unsafe, or non-number minor units", () => {
    expect(money(10.5, "NGN")).toBeNull();
    expect(money(-100, "NGN")).toBeNull();
    expect(money(2 ** 53, "NGN")).toBeNull();
    expect(money("100", "NGN")).toBeNull();
    expect(money(undefined, "NGN")).toBeNull();
    expect(money(Number.NaN, "NGN")).toBeNull();
  });
});
