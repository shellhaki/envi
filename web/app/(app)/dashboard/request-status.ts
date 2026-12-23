type RequestStatus = { filled: boolean; runtime: boolean; authorized: boolean; optional?: boolean };

// A saved value can still require a separate runtime decision. Optional keys
// remain actionable without counting against required readiness.
export function needsAction(row: RequestStatus) {
  return !row.filled || (row.runtime && !row.authorized);
}

export function groupRequests<T extends RequestStatus>(rows: T[]) {
  const pending: T[] = [];
  const ready: T[] = [];
  let required = 0;
  let requiredReady = 0;
  for (const row of rows) {
    const waiting = needsAction(row);
    (waiting ? pending : ready).push(row);
    if (!row.optional) {
      required++;
      if (!waiting) requiredReady++;
    }
  }
  return { pending, ready, required, requiredReady };
}
