"use client";
import { memo, useId } from "react";

/**
 * A focal loading indicator, for the moments where there is nothing on screen
 * yet and the wait deserves a centrepiece. It is the Envi mark itself: the
 * black bar draws once, then the three ember dots keep time until the content
 * lands. Static when the OS asks for reduced motion.
 *
 * Lists use skeletons instead (see Skeleton in the dashboard): a shape that
 * matches the content holds the layout still, so nothing jumps when the data
 * lands. Buttons use the small CSS `.spinner`, because this animation needs
 * room to read as anything but a smudge.
 */
const DOT_DELAYS = ["0.15s", "0.3s", "0.45s"] as const;

const Loader = memo(function Loader({ label, size = 44 }: { label: string; size?: number }) {
  const gradient = useId();
  return (
    <div className="loader" role="status" aria-live="polite">
      <svg className="logo-loader" width={Math.max(size, 44) * 2} height={Math.max(size, 44)} viewBox="0 0 120 60" aria-hidden="true">
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#ff5a1f" />
            <stop offset="0.6" stopColor="#ff9b3d" />
            <stop offset="1" stopColor="#ffc07a" />
          </linearGradient>
        </defs>
        <rect className="logo-loader-bar" x="8" y="6" width="104" height="18" rx="3" />
        <circle className="logo-loader-dot" cx="28" cy="46" r="8" fill={`url(#${gradient})`} style={{ animationDelay: DOT_DELAYS[0] }} />
        <circle className="logo-loader-dot" cx="60" cy="46" r="8" fill={`url(#${gradient})`} style={{ animationDelay: DOT_DELAYS[1] }} />
        <circle className="logo-loader-dot" cx="92" cy="46" r="8" fill={`url(#${gradient})`} style={{ animationDelay: DOT_DELAYS[2] }} />
      </svg>
      <span className="loader-label">{label}</span>
    </div>
  );
});

export default Loader;
