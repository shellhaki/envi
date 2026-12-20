"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import "./mobile-sidebar.css";
import Brand from "./brand";
import { Menu, X } from "./icons";

export default function MobileSidebar({ children, brand = <Brand /> }: { brand?: React.ReactNode; children: React.ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 901px)");
    const dismiss = () => dialog.current?.close();
    dismiss();
    desktop.addEventListener("change", dismiss);
    return () => desktop.removeEventListener("change", dismiss);
  }, [pathname]);

  return <div className="mobile-sidebar">
    <button type="button" aria-label="Open navigation" aria-controls="workspace-navigation"
      aria-haspopup="dialog" aria-expanded={open} onClick={() => {
        dialog.current?.showModal();
        setOpen(true);
      }}><Menu /></button>
    <dialog ref={dialog} id="workspace-navigation" className="workspace-drawer" data-shortcut="ignore" aria-label="Workspace navigation"
      onClose={() => setOpen(false)} onClick={event => {
        if (event.target === event.currentTarget || (event.target as Element).closest("a")) event.currentTarget.close();
      }}>
      <div className="drawer-body">
        <div className="drawer-head">
          {brand}
          <button type="button" aria-label="Close navigation" onClick={() => dialog.current?.close()}><X /></button>
        </div>
        {children}
      </div>
    </dialog>
  </div>;
}
