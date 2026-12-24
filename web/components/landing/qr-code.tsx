import { encode } from "uqr";

// A working QR code drawn with round dots, like the logo.
export default function QrCode({ text }: { text: string }) {
  const { data, size } = encode(text, { border: 0 });
  return <svg viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
    <path stroke="currentColor" strokeWidth=".92" strokeLinecap="round"
      d={data.flatMap((row, y) => row.flatMap((on, x) => on ? `M${x + 0.5} ${y + 0.5}h0` : [])).join("")} />
  </svg>;
}
