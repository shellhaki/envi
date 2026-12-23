import Script from "next/script";

// Customer-service chat (Pingback), public pages only: landing + docs.
// Never mount this in the dashboard or auth layouts -- a third-party
// script has no business running where secrets are on screen.
// lazyOnload keeps the ~319KB widget out of first paint and off the
// landing critical path; it loads in browser idle time.
export default function PingbackWidget() {
  return (
    <Script
      src="https://app.pingback.live/pingback.js"
      data-widget-id="wdg_e0d3de998a74"
      strategy="lazyOnload"
    />
  );
}
