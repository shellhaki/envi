"use client";
import { useState } from "react";

// Avatar shows someone's picture, or their initials without one. A picture changed in another product can be gone
// for a few minutes before the new address arrives here, so one that fails to load gives way to initials too.
export default function Avatar({ picture, initials, large = false }: { picture?: string | null; initials: string; large?: boolean }) {
  const [broken, setBroken] = useState<string | null>(null);
  // An image can fail before React starts listening, so look once when it appears as well.
  const check = (image: HTMLImageElement | null) => { if (image?.complete && !image.naturalWidth) setBroken(image.src); };
  return <span className={large ? "avatar large" : "avatar"} aria-hidden="true">
    {/* A small, already optimised WebP from Envi Auth. */}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {picture && picture !== broken ? <img ref={check} src={picture} alt="" referrerPolicy="no-referrer" onError={() => setBroken(picture)} /> : initials}
  </span>;
}
