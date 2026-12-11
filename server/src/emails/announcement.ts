import type { Message } from "../mail";
import { escapeHtml, hostOf } from "./html";
import { layout } from "./layout";

export function announcementEmail(to: string, subject: string, body: string, webUrl: string): Message {
  const web = webUrl.trim() || "https://cloud.envisecrets.com";
  return {
    to,
    subject,
    text: `${body}\n\n—\nEnvi\n${web}\n\nReply to this email to reach us, or reply with "unsubscribe" to stop receiving these.\n`,
    html: html(subject, body, web),
    headers: { "List-Unsubscribe": `<mailto:unsubscribe@${hostOf(web) || "envisecrets.com"}?subject=unsubscribe>` },
  };
}

// html escapes what the operator typed and keeps their paragraph breaks.
function html(subject: string, body: string, web: string) {
  const paragraphs = body
    .replaceAll("\r\n", "\n")
    .split("\n\n")
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => escapeHtml(block).replaceAll("\n", "<br>"));
  return layout({
    preheader: body.trim().split(/\s+/).join(" ").slice(0, 140),
    title: subject,
    body: paragraphs,
    footer: `You receive these because you have an Envi account at <a href="${escapeHtml(web)}" style="color:#a3a3a3;">${hostOf(web) || "envisecrets.com"}</a>. Reply with &ldquo;unsubscribe&rdquo; to stop.`,
    webUrl: web,
  });
}
