type RequestStatus = { filled: boolean; runtime: boolean; authorized: boolean };

// A saved value can still require a separate runtime decision.
function needsAction(row: RequestStatus) {
  return !row.filled || (row.runtime && !row.authorized);
}

export function groupRequests<T extends RequestStatus>(rows: T[]) {
  const pending: T[] = [];
  const ready: T[] = [];
  for (const row of rows) (needsAction(row) ? pending : ready).push(row);
  return { pending, ready };
}
