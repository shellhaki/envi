// A coupon link has to survive signing in or signing up, so its code waits in a cookie until the billing page uses it.
export const couponCookie = "envi_coupon";

export function waitingCoupon(cookies: string): string {
  const found = cookies.split("; ").find((c) => c.startsWith(couponCookie + "="));
  const code = found?.slice(couponCookie.length + 1) ?? "";
  return isCode(code) ? code : "";
}

// Where a new person goes once their account is set up.
export const afterSetup = () => (waitingCoupon(document.cookie) ? "/dashboard/billing" : "/dashboard");

export function forgetCoupon() {
  document.cookie = `${couponCookie}=; path=/; max-age=0`;
}

export const isCode = (code: string) => /^[A-Z0-9-]{12,24}$/.test(code);
