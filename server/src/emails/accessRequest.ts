import type { Message } from "../mail";
import { escapeHtml } from "./html";

// The requester's address is a verified sign-in email and the names are typed by project members, so all
// are escaped in the HTML and kept to one line in subjects.
const oneLine = (s: string) => s.replace(/[\r\n]+/g, " ").trim();

function card(title: string, body: string, button?: { href: string; label: string }): string {
  const action = button
    ? `<a href="${escapeHtml(button.href)}" style="display:inline-block;background:#0c111d;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:12px 22px;border-radius:8px;">${button.label}</a>`
    : "";
  return `<!doctype html>
<html><body style="margin:0;padding:32px 16px;background:#f6f7f9;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0c111d;">
<div style="max-width:480px;margin:0 auto;background:#ffffff;border:1px solid #e4e7ec;border-radius:12px;padding:32px;">
<p style="margin:0 0 8px;font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#667085;">Envi</p>
<h1 style="margin:0 0 16px;font-size:20px;">${title}</h1>
<p style="margin:0 0 24px;color:#475467;font-size:14px;line-height:1.6;">${body}</p>
${action}
</div></body></html>`;
}

// accessRequestEmail tells a project's manager that someone asked for access.
export function accessRequestEmail(to: string, requester: string, projectName: string, envName: string, webUrl: string): Message {
  const link = webUrl.replace(/\/+$/, "") + "/access-requests";
  const where = envName ? `${projectName} (${envName})` : projectName;
  const text =
    `${requester} asked for access to ${where} on Envi. They ran envi in a folder with the project's envi.toml.\n\n` +
    `Approve or decline it: ${link}\n\nYou can also do this in the Envi app for Mac. If you don't know them, decline it.`;
  const html = card(
    `${escapeHtml(requester)} asked for access`,
    `<strong>${escapeHtml(requester)}</strong> asked for access to <strong>${escapeHtml(where)}</strong>. They ran envi in a folder with the project&rsquo;s envi.toml. If you don&rsquo;t know them, decline it.`,
    { href: link, label: "Review the request" },
  );
  return { to, subject: `${oneLine(requester)} asked for access to ${oneLine(projectName)}`, text, html };
}

// accessApprovedEmail tells the requester they're in.
export function accessApprovedEmail(to: string, projectName: string, permission: string): Message {
  const text = `Your request for access to ${projectName} on Envi was approved, with ${permission} access.\n\nRun envi in the project's folder to start.`;
  const html = card(
    `You have access to ${escapeHtml(projectName)}`,
    `Your request was approved, with <strong>${escapeHtml(permission)}</strong> access. Run <code>envi</code> in the project&rsquo;s folder to start.`,
  );
  return { to, subject: `You have access to ${oneLine(projectName)} on Envi`, text, html };
}
