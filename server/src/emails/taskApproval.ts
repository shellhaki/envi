import type { Message } from "../mail";
import { escapeHtml } from "./html";
import { fallbackLink, layout } from "./layout";

const oneLine = (s: string) => s.replace(/[\r\n]+/g, " ").trim();

// taskApprovalEmail tells a project's managers an agent task needs a decision.
// It names the command and the secret names, never a value.
export function taskApprovalEmail(
  to: string,
  agent: string,
  command: string,
  projectName: string,
  envName: string,
  secretNames: string[],
  reason: string,
  webUrl: string,
  description = "",
): Message {
  const link = webUrl.replace(/\/+$/, "") + "/dashboard?inbox=1";
  const why =
    reason === "changed"
      ? "The code this command runs changed since it was approved."
      : reason === "new_secret"
        ? "It asks for a secret it was not approved for before."
        : reason === "unlock"
          ? "You always allow this command. The agent started a new session or a value changed, so its secrets need unlocking again."
        : reason === "production"
          ? "Production tasks ask every run."
          : "This task has not been approved before.";
  const text =
    `Allow ${agent} to run "${command}"?\n\n` +
    (description ? `Agent says: ${description}\n` : "") +
    `Project: ${projectName} (${envName})\nSecrets: ${secretNames.join(", ")}\n${why}\n\n` +
    `Answer in Envi: ${link}\n\nIf you don't recognize this, deny it.`;
  const html = layout({
    preheader: `${oneLine(agent)} wants to run ${oneLine(command)} in ${oneLine(projectName)}.`,
    title: "An agent task needs approval",
    highlight: "approval",
    body: [
      `Allow <strong style="color:#000;">${escapeHtml(agent)}</strong> to run <code style="font-family:ui-monospace,Menlo,monospace;font-size:13px;background:#f5f5f5;border:1px solid #e8e8e8;padding:2px 6px;">${escapeHtml(command)}</code> in <strong style="color:#000;">${escapeHtml(projectName)} (${escapeHtml(envName)})</strong>?`,
      ...(description ? [`Agent says: ${escapeHtml(description)}`] : []),
      `Secrets: ${escapeHtml(secretNames.join(", "))}. ${escapeHtml(why)}`,
      "Answer from the bell in Envi: approve once, always allow this command, or deny. If you don't recognize it, deny it.",
    ],
    button: { href: link, label: "Review the request" },
    after: [fallbackLink(link)],
    footer: "You manage this project on Envi, so agent task approvals come to you.",
    webUrl,
  });
  return {
    to,
    subject: `Allow ${oneLine(agent)} to run "${oneLine(command)}" in ${oneLine(projectName)}?`,
    text,
    html,
  };
}
