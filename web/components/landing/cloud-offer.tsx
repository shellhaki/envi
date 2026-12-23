"use client";

import { X } from "@/components/icons";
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
    The first month of Envi Cloud Team is free.
    <a href={`${CLOUD_URL}/billing`}>View billing</a>
    <button type="button" aria-label="Dismiss offer" onClick={(event) => {
      const offer = event.currentTarget.closest("aside");
      if (offer) offer.hidden = true;
      try {
        sessionStorage.setItem(dismissal, "1");
      } catch { /* Still dismiss for this page. */ }
    }}><X aria-hidden="true" /></button>
  </aside>;
}
