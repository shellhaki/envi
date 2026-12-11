import type { Message } from "../mail";
import type { Invitation } from "../services/invitations";
import { escapeHtml } from "./html";
import { fallbackLink, layout } from "./layout";

export function invitationEmail(invitation: Invitation, projectName: string, webUrl: string): Message {
  const link = webUrl.replace(/\/+$/, "") + "/invite/" + invitation.Token;
  const expiry = formatExpiry(invitation.ExpiresAt);
  const permission = invitation.Permission;
  // The project name is whatever the inviter typed, so it is escaped in the HTML and kept to one line
  // in the subject.
  const name = escapeHtml(projectName);
  const safePermission = escapeHtml(permission);
  const subjectName = projectName.replace(/[\r\n]+/g, " ").trim();

  const text =
    `You've been invited to collaborate on ${projectName} on Envi, with ${permission} access.\n\n` +
    `Accept your invitation: ${link}\n\n` +
    `If you don't have an Envi account yet, this link will let you create one with ${permission} access already waiting.\n\n` +
    `This invitation expires on ${expiry}.`;

  const html = layout({
    preheader: `Join ${subjectName} on Envi, with ${permission} access.`,
    title: `You're invited to ${subjectName}`,
    highlight: "invited",
    body: [
      `You&rsquo;ve been invited to collaborate on <strong style="color:#000;">${name}</strong> with <strong style="color:#000;">${safePermission}</strong> access.`,
      "No Envi account yet? The link makes one for you, with your access already waiting.",
    ],
    button: { href: link, label: "Accept invitation" },
    after: [`This invitation expires on ${expiry}.`, fallbackLink(link)],
    footer: "Someone on Envi invited this email address to a project.",
    webUrl,
  });

  return { to: invitation.Email, subject: `You're invited to ${subjectName} on Envi`, text, html };
}

// formatExpiry writes a date like "Jan 2, 2006 at 3:04 PM UTC".
function formatExpiry(date: Date): string {
  const day = date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const time = date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
  return `${day} at ${time} UTC`;
}
