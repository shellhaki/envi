import { RefreshCw } from "./icons";

type Props = {
  onClick: () => void;
  busy: boolean;
  disabled?: boolean;
};

export default function RefreshButton({ onClick, busy, disabled }: Props) {
  return (
    <button type="button" className="icon-btn refresh-button" aria-label="Refresh"
      title={busy ? "Refreshing…" : "Refresh"} aria-busy={busy}
      disabled={disabled || busy} onClick={onClick}>
      <RefreshCw />
    </button>
  );
}
