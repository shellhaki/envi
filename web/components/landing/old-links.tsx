"use client";

import { useEffect } from "react";

const MOVED = ["#secrets", "#access", "#audit", "#install", "#pricing"];

// The Secrets page used to be the home page. Browsers never send the # part, so old links are moved on here.
export default function OldLinks() {
  useEffect(() => {
    if (MOVED.includes(location.hash)) location.replace(`/secrets${location.hash}`);
  }, []);
  return null;
}
