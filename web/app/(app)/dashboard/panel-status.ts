import { useLayoutEffect } from "react";

export const sections = ["Requests", "Secret proxy", "Minted credentials"] as const;
export type Section = typeof sections[number];
export type Status = { count: number; busy: boolean; dirty: boolean; resetOnClose: boolean };
export type Report = (section: Section, status: Status) => void;

// Report before paint so an immediate Escape sees the latest draft. The trigger and panels
// share those results, including while the dialog is closed.
export function usePanelStatus(report: Report, section: Section, count: number, busy: boolean, dirty: boolean, resetOnClose = dirty) {
  useLayoutEffect(() => report(section, { count, busy, dirty, resetOnClose }), [report, section, count, busy, dirty, resetOnClose]);
}

