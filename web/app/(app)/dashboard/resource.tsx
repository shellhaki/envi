"use client";
import { useEffect, useState } from "react";
import { RefreshCw } from "@/components/icons";

export function list<T>(value: T[]): T[] {
  if (!Array.isArray(value)) throw new Error("The server returned an invalid list.");
  return value;
}

// Key by the stable loader so a previous scope can never flash during navigation.
export function useResource<T>(load: (() => Promise<T>) | null) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ load: typeof load; revision: number; data?: T; error?: string }>();
  useEffect(() => {
    if (!load) return;
    let current = true;
    load()
      .then((data) => {
        if (current) setResult({ load, revision, data });
      })
      .catch((error) => {
        if (current) setResult({ load, revision, error: error.message || "Request failed" });
      });
    return () => {
      current = false;
    };
  }, [load, revision]);
  const latest = result && result.load === load && result.revision === revision ? result : undefined;
  return { data: latest?.data, error: latest?.error, retry: () => setRevision((n) => n + 1) };
}

export function Retry({ error, retry }: { error: string; retry: () => void }) {
  return (
    <div className="resource-error" role="alert">
      <span>{error}</span>
      <button type="button" className="button secondary" onClick={retry}>
        <RefreshCw />
        Retry
      </button>
    </div>
  );
}

export function Skeleton({ rows = 1 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading" className="resource-loading">
      {Array.from({ length: rows }, (_, i) => (
        <span className="skeleton" key={i} />
      ))}
    </div>
  );
}
