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
