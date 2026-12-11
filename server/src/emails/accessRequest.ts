import type { Message } from "../mail";
import { escapeHtml } from "./html";
import { fallbackLink, layout } from "./layout";

// The requester's address is a verified sign-in email and the names are typed by project members, so all
// are escaped in the HTML and kept to one line in subjects.
const oneLine = (s: string) => s.replace(/[\r\n]+/g, " ").trim();

// accessRequestEmail tells a project's manager that someone asked for access.
export function accessRequestEmail(to: string, requester: string, projectName: string, envName: string, webUrl: string): Message {
  const link = webUrl.replace(/\/+$/, "") + "/access-requests";
  const where = envName ? `${projectName} (${envName})` : projectName;
  const text =
    `${requester} asked for access to ${where} on Envi. They ran envi in a folder with the project's envi.toml.\n\n` +
    `Approve or decline it: ${link}\n\nYou can also do this in the Envi app for Mac. If you don't know them, decline it.`;
  const html = layout({
    preheader: `${oneLine(requester)} wants access to ${oneLine(where)}.`,
    title: "Someone asked for access",
    highlight: "access",
    body: [
      `<strong style="color:#000;">${escapeHtml(requester)}</strong> asked for access to <strong style="color:#000;">${escapeHtml(where)}</strong>. They ran envi in a folder with the project&rsquo;s envi.toml.`,
      "If you don&rsquo;t know them, decline it. You can also answer from the Envi app for Mac.",
    ],
    button: { href: link, label: "Review the request" },
    after: [fallbackLink(link)],
    footer: "You manage this project on Envi, so access requests come to you.",
    webUrl,
  });
  return { to, subject: `${oneLine(requester)} asked for access to ${oneLine(projectName)}`, text, html };
}

// accessApprovedEmail tells the requester they're in.
export function accessApprovedEmail(to: string, projectName: string, permission: string): Message {
  const text = `Your request for access to ${projectName} on Envi was approved, with ${permission} access.\n\nRun envi in the project's folder to start.`;
  const html = layout({
    preheader: `Your request for ${oneLine(projectName)} was approved.`,
    title: `You have access to ${oneLine(projectName)}`,
    highlight: "access",
    body: [
      `Your request was approved, with <strong style="color:#000;">${escapeHtml(permission)}</strong> access.`,
      `Run <code style="font-family:ui-monospace,Menlo,monospace;font-size:13px;background:#f5f5f5;border:1px solid #e8e8e8;padding:2px 6px;">envi</code> in the project&rsquo;s folder to start.`,
    ],
    footer: "You asked for access to this project on Envi.",
  });
  return { to, subject: `You have access to ${oneLine(projectName)} on Envi`, text, html };
}
