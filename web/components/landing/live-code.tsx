"use client";

import { useState } from "react";

// Made-up codes, only to show how the app looks.
const CODES = ["482913", "071658", "935204", "260847", "618392"];

// A sign-in code that changes when its bar runs out. The bar is a CSS animation, so nothing ticks in JavaScript,
// and with reduced motion the code stands still.
export default function LiveCode() {
  const [turn, setTurn] = useState(0);
  const code = CODES[turn % CODES.length];
  return <div className="live-code" aria-hidden="true">
    <div className="live-digits">
      {[...code].map((digit, i) => <span className="live-digit" key={i}><span className="live-window">
        <span style={{ transform: `translateY(-${Number(digit) * 10}%)`, transitionDelay: `${i * 45}ms` }}>
          {"0123456789".split("").map((n) => <b key={n}>{n}</b>)}
        </span>
      </span></span>)}
    </div>
    <div className="live-bar"><i onAnimationIteration={() => setTurn((t) => t + 1)} /></div>
  </div>;
}

/** The box on a sign-in page where the same code types itself in. Its loop is as long as the bar above. */
export function TypedCode() {
  const [turn, setTurn] = useState(0);
  const code = CODES[turn % CODES.length];
  return <div className="login-code">
    {[...code].map((digit, i) => <span key={i}>
      <em style={{ animationDelay: `${i * 0.07}s` }} onAnimationIteration={i === 5 ? () => setTurn((t) => t + 1) : undefined}>{digit}</em>
    </span>)}
  </div>;
}
