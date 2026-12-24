type RequestStatus = { filled: boolean; runtime: boolean; authorized: boolean };

// Filled is done: using the secret is approved per command, not per secret.
function needsAction(row: RequestStatus) {
  return !row.filled;
}

export function groupRequests<T extends RequestStatus>(rows: T[]) {
  const pending: T[] = [];
  const ready: T[] = [];
  for (const row of rows) (needsAction(row) ? pending : ready).push(row);
  return { pending, ready };
}
