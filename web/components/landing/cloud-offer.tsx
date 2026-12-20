"use client";

import { ArrowRight, X } from "@/components/icons";
import { CLOUD_URL } from "@/lib/site";

const dismissal = "envi-cloud-team-month-dismissed";

function restoreOffer(element: HTMLElement | null) {
  if (!element) return;
  try {
    element.hidden = sessionStorage.getItem(dismissal) === "1";
  } catch { /* Storage may be disabled. */ }
}

export default function CloudOffer() {
  return <aside ref={restoreOffer} className="cloud-offer" aria-label="Envi Cloud offer">
    <span>Envi Cloud</span>
    Team plan free for the first month.
    <a href={`${CLOUD_URL}/billing`}>View billing <ArrowRight aria-hidden="true" /></a>
    <button type="button" aria-label="Dismiss offer" onClick={(event) => {
      const offer = event.currentTarget.closest("aside");
      if (offer) offer.hidden = true;
      try {
        sessionStorage.setItem(dismissal, "1");
      } catch { /* Still dismiss for this page. */ }
    }}><X aria-hidden="true" /></button>
  </aside>;
}
