import { useState } from "react";
import { RefreshCw } from "./icons";

export function RefreshButton({ load }: { load: () => Promise<unknown> | undefined }) {
  const [busy, setBusy] = useState(false);

  async function refresh() {
    setBusy(true);
    try { await load(); }
    finally { setBusy(false); }
  }

  return (
    <button type="button" className="icon-button refresh-button" aria-label="Refresh"
      title={busy ? "Refreshing…" : "Refresh"} aria-busy={busy}
      disabled={busy} onClick={refresh}>
      <RefreshCw />
    </button>
  );
}
