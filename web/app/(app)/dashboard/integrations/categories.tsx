"use client";

import { useState, type ReactNode } from "react";

export default function Categories({ children }: { children: ReactNode[] }) {
  const names = ["Deployment platforms", "Workflows"];
  const [tab, setTab] = useState(0);
  return (
    <>
      <div className="studio-tabs" role="tablist" aria-label="Integration categories">
        {names.map((name, i) => (
          <button
            key={name}
            id={"category-" + i}
            role="tab"
            aria-selected={tab === i}
            aria-controls={"catalog-" + i}
            tabIndex={tab === i ? 0 : -1}
            onClick={() => setTab(i)}
            onKeyDown={(e) => {
              const next =
                e.key === "Home"
                  ? 0
                  : e.key === "End"
                    ? names.length - 1
                    : e.key === "ArrowRight"
                      ? (i + 1) % names.length
                      : e.key === "ArrowLeft"
                        ? (i + names.length - 1) % names.length
                        : null;
              if (next === null) return;
              e.preventDefault();
              setTab(next);
              document.getElementById("category-" + next)?.focus();
            }}
          >
            {name}
          </button>
        ))}
      </div>
      {children.map((child, i) => (
        <div
          key={names[i]}
          role="tabpanel"
          id={"catalog-" + i}
          hidden={tab !== i}
          aria-labelledby={"category-" + i}
        >
          {child}
        </div>
      ))}
    </>
  );
}
