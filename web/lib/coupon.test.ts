import { expect, test } from "bun:test";
import { isCode, waitingCoupon } from "./coupon";

test("the waiting coupon is read from the cookies, and anything odd is ignored", () => {
  expect(waitingCoupon("a=1; envi_coupon=ENVI-7KQM-2XWP-H4RT; b=2")).toBe("ENVI-7KQM-2XWP-H4RT");
  expect(waitingCoupon("a=1")).toBe("");
  expect(waitingCoupon("envi_coupon=<script>")).toBe("");
  expect(isCode("ENVI-7KQM-2XWP-H4RT\n")).toBe(false);
});
