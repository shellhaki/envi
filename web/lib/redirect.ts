// leaveTo sends the browser to a URL the API handed back (a checkout or billing portal page), but only
// if it is an https:// address. Anything else (javascript:, data:, http:) is refused.
export function leaveTo(url: string): boolean {
  try {
    if (new URL(url).protocol !== "https:") return false;
  } catch {
    return false;
  }
  window.location.href = url;
  return true;
}

// Only a Paystack https checkout may take the browser away from Envi.
// Paystack serves its hosted checkout from checkout.paystack.com.
export function isPaystackCheckoutUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.hostname === "checkout.paystack.com";
  } catch {
    return false;
  }
}
