"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { ArrowRight } from "@/components/icons";
import ProductMark from "@/components/product-mark";
import { PRODUCTS, type ProductId } from "@/lib/products";

// Three product windows side by side. Choosing a product slides its window to the front.
export default function ProductStage({ windows, children }: { windows: Record<ProductId, ReactNode>; children?: ReactNode }) {
  const [front, setFront] = useState(0);
  const product = PRODUCTS[front];
  return <div className="stage-area">
    <div className="stage-tabs" role="group" aria-label="Choose a product">
      {PRODUCTS.map((p, i) => <button key={p.id} type="button" aria-pressed={i === front} onClick={() => setFront(i)}>
        <ProductMark id={p.id} /><span><strong>{p.name}</strong><small>{p.live ? "Available now" : "Coming soon"}</small></span>
      </button>)}
    </div>
    <div className="stage">
      {children}
      {PRODUCTS.map((p, i) => {
        const place = ["front", "right", "left"][(i - front + 3) % 3];
        return <div key={p.id} className={`stage-window ${place}`} aria-hidden="true" onClick={() => setFront(i)}>{windows[p.id]}</div>;
      })}
    </div>
    <p className="stage-line" aria-live="polite">
      <span>{product.line}.</span> <Link href={product.href}>See {product.name} <ArrowRight aria-hidden="true" /></Link>
    </p>
  </div>;
}
