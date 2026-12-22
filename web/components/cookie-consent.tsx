"use client";
import { useCallback, useEffect, useState } from "react";
import { Cookie } from "@/components/icons";

const KEY = "envi_cookie_consent";

function consentGiven() {
  try { return !!localStorage.getItem(KEY); } catch {}
  try { return !!sessionStorage.getItem(KEY); } catch { return false; }
}

export default function CookieConsent() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    // Deferred a frame so the state update happens outside the effect's own
    // synchronous pass, rather than as a same-tick setState-during-render.
    const id = requestAnimationFrame(() => {
      // Private browsing or a blocked store — err toward showing the notice
      // rather than silently skipping it.
      if (!consentGiven()) setVisible(true);
    });
    return () => cancelAnimationFrame(id);
  }, []);
  const accept = useCallback(() => {
    try { localStorage.setItem(KEY, "1"); }
    catch {
      // Blocked local store: keep the dismissal for this session instead of
      // showing the notice again on every navigation in this tab.
      try { sessionStorage.setItem(KEY, "1"); } catch {}
    }
    setVisible(false);
  }, []);
  // No Escape-to-accept shortcut: this is a non-modal notice, and pressing
  // Escape for any other purpose must never be recorded as consent.
  // Persisting happens only via the accept button below.
  if (!visible) return null;
  return (
    <div className="cookie-consent" role="region" aria-live="polite" aria-label="Cookie notice" aria-describedby="cookie-consent-text">
      <Cookie className="cookie-consent-icon" aria-hidden="true" />
      <p id="cookie-consent-text">We use one essential cookie to keep you signed in, plus a support chat widget on public pages. No tracking, no analytics.</p>
      <button type="button" className="button primary" onClick={accept}>Accept essential cookie</button>
    </div>
  );
}
