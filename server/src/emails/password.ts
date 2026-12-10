import type { Message } from "../mail";
import { escapeHtml } from "./html";

function card(title: string, paragraphs: string[], button: { href: string; label: string }): string {
  return `<!doctype html>
<html><body style="margin:0;padding:32px 16px;background:#f6f7f9;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0c111d;">
<div style="max-width:480px;margin:0 auto;background:#ffffff;border:1px solid #e4e7ec;border-radius:12px;padding:32px;">
<p style="margin:0 0 8px;font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#667085;">Envi</p>
<h1 style="margin:0 0 16px;font-size:20px;">${title}</h1>
${paragraphs.map((p) => `<p style="margin:0 0 16px;color:#475467;font-size:14px;line-height:1.6;">${p}</p>`).join("\n")}
<a href="${escapeHtml(button.href)}" style="display:inline-block;margin-top:8px;background:#0c111d;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:12px 22px;border-radius:8px;">${button.label}</a>
<p style="margin:24px 0 0;color:#98a2b3;font-size:12px;line-height:1.5;">Envi never asks for your password by email. The link works once and expires in 7 days.</p>
</div></body></html>`;
}

// setPasswordEmail carries a set-password link. `moved` is the one sent when Envi switched to keys
// protected by passwords; otherwise it is a new link someone asked for.
export function setPasswordEmail(to: string, link: string, moved: boolean): Message {
  const intro = moved
    ? "Envi now protects your secrets with keys that only your password unlocks. A copy of our database, or the server key we used before, no longer decrypts them."
    : "You asked for a new link to set your Envi password.";
  const next = "Choose a password, then set up two-step sign-in with any authenticator app. You'll get a recovery key to keep somewhere safe: it is the only way back in if you forget your password.";
  const text = `${intro}\n\n${next}\n\nSet your password: ${link}\n\nEnvi never asks for your password by email. The link works once and expires in 7 days.`;
  return {
    to,
    subject: moved ? "Set your Envi password" : "Your new Envi password link",
    text,
    html: card("Set your password", [escapeHtml(intro), escapeHtml(next)], { href: link, label: "Set your password" }),
  };
}
