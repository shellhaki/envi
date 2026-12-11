// The one layout every Envi email uses, drawn to match the homepage: a square white card on a pale page,
// black and white doing the work, ember only on the main button and the thin rule on top of the card.
//
// Email clients are old browsers with odd rules, so this is tables and inline styles only: no <style>
// block (Gmail drops it), no remote images (often blocked, and a self-hosted instance shouldn't call home),
// and a solid colour behind every gradient for clients that ignore gradients (Outlook).

import { escapeHtml } from "./html";

export const C = {
  page: "#fafafa", card: "#ffffff", line: "#e8e8e8", ink: "#000000", body: "#404040", muted: "#737373", faint: "#a3a3a3",
  quiet: "#f5f5f5", ember: "#ff9b3d", emberGradient: "linear-gradient(90deg,#ff5a1f,#ff9b3d 60%,#ffc07a)",
};
const SANS = "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const MONO = "'JetBrains Mono',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace";

export type Layout = {
  // preheader: the grey line inbox lists show after the subject.
  preheader: string;
  title: string;
  // highlight: one word of the title marked in ember, as the homepage headings do. Optional.
  highlight?: string;
  // body: paragraphs of trusted HTML (callers escape what people typed).
  body: string[];
  code?: string;
  button?: { href: string; label: string };
  // after: smaller paragraphs under the button (expiry, fallback link, "didn't ask for this?").
  after?: string[];
  // footer: why this email came, in one line.
  footer: string;
  webUrl?: string;
};

export function layout(l: Layout): string {
  const web = (l.webUrl || "https://cloud.envisecrets.com").replace(/\/+$/, "");
  const title = l.highlight && l.title.includes(l.highlight)
    ? escapeHtml(l.title).replace(escapeHtml(l.highlight), mark(escapeHtml(l.highlight)))
    : escapeHtml(l.title);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${escapeHtml(l.title)}</title></head>
<body style="margin:0;padding:0;background:${C.page};-webkit-font-smoothing:antialiased;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(l.preheader)}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.page};">
<tr><td align="center" style="padding:40px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">

<tr><td style="padding:0 0 20px;">${logo()}</td></tr>

<tr><td style="background:${C.card};border:1px solid ${C.line};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="height:3px;background:${C.ember};background-image:${C.emberGradient};font-size:0;line-height:0;">&nbsp;</td></tr></table>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding:36px 40px 40px;font-family:${SANS};">
    <h1 style="margin:0 0 18px;font-family:${SANS};font-size:28px;line-height:1.2;font-weight:600;letter-spacing:-.03em;color:${C.ink};">${title}</h1>
    ${l.body.map((p) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:${C.body};">${p}</p>`).join("\n    ")}
    ${l.code ? codeBox(l.code) : ""}
    ${l.button ? button(l.button) : ""}
    ${(l.after ?? []).map((p) => `<p style="margin:16px 0 0;font-size:13px;line-height:1.6;color:${C.muted};">${p}</p>`).join("\n    ")}
  </td></tr></table>
</td></tr>

<tr><td style="padding:24px 4px 0;font-family:${SANS};">
  <p style="margin:0 0 10px;font-size:12px;line-height:1.6;color:${C.muted};">
    <a href="${escapeHtml(web)}" style="color:${C.muted};text-decoration:none;">Dashboard</a>&nbsp;&nbsp;&middot;&nbsp;&nbsp;<a href="https://docs.envisecrets.com" style="color:${C.muted};text-decoration:none;">Docs</a>&nbsp;&nbsp;&middot;&nbsp;&nbsp;<a href="https://envisecrets.com/changelog" style="color:${C.muted};text-decoration:none;">Changelog</a>&nbsp;&nbsp;&middot;&nbsp;&nbsp;<a href="https://github.com/shellhaki/envi" style="color:${C.muted};text-decoration:none;">GitHub</a>
  </p>
  <p style="margin:0;font-size:12px;line-height:1.6;color:${C.faint};">${l.footer}</p>
</td></tr>

</table>
</td></tr></table>
</body></html>`;
}

// The logo drawn in HTML: the black bar (the key), three ember dots under it (the hidden value), then
// the word. No image to block.
function logo(): string {
  const dot = `<td style="width:6px;height:6px;background:${C.ember};border-radius:3px;font-size:0;line-height:0;">&nbsp;</td>`;
  const gap = `<td style="width:3px;font-size:0;line-height:0;">&nbsp;</td>`;
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
    <td style="vertical-align:middle;padding-right:8px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0">
        <tr><td colspan="5" style="width:24px;height:6px;background:${C.ink};border-radius:3px;font-size:0;line-height:0;">&nbsp;</td></tr>
        <tr><td colspan="5" style="height:3px;font-size:0;line-height:0;">&nbsp;</td></tr>
        <tr>${dot}${gap}${dot}${gap}${dot}</tr>
      </table>
    </td>
    <td style="vertical-align:middle;font-family:${SANS};font-size:24px;font-weight:700;letter-spacing:-.04em;color:${C.ink};line-height:1;">envi</td>
  </tr></table>`;
}

function mark(word: string): string {
  return `<span style="background:${C.ember};background-image:${C.emberGradient};color:${C.ink};padding:0 .12em;">${word}</span>`;
}

function codeBox(code: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 8px;">
      <tr><td align="center" style="padding:22px 16px;background:${C.quiet};border:1px solid ${C.line};font-family:${MONO};font-size:34px;font-weight:700;letter-spacing:.32em;color:${C.ink};">${escapeHtml(code)}</td></tr>
    </table>`;
}

// The main button: ember with black text and a chevron, square, as on the homepage. One per email.
function button(b: { href: string; label: string }): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:12px 0 4px;">
      <tr><td style="background:${C.ember};background-image:${C.emberGradient};">
        <a href="${escapeHtml(b.href)}" style="display:inline-block;padding:14px 24px;font-family:${SANS};font-size:15px;font-weight:600;letter-spacing:-.01em;color:${C.ink};text-decoration:none;">&rsaquo;&nbsp;&nbsp;${escapeHtml(b.label)}</a>
      </td></tr>
    </table>`;
}

// fallbackLink is the "button not working?" line, with the link written out.
export function fallbackLink(href: string): string {
  return `Button not working? Paste this into your browser:<br><a href="${escapeHtml(href)}" style="color:${C.muted};word-break:break-all;">${escapeHtml(href)}</a>`;
}
