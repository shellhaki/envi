import type { Message } from "../mail";
import { escapeHtml } from "./html";
import { fallbackLink, layout } from "./layout";

// setPasswordEmail carries a set-password link. `moved` is the one sent when Envi switched to keys
// protected by passwords; otherwise it is a new link someone asked for.
export function setPasswordEmail(to: string, link: string, moved: boolean): Message {
  const intro = moved
    ? "Envi now protects your secrets with keys that only your password unlocks. A copy of our database, or the server key we used before, no longer decrypts them."
    : "You asked for a link to get your Envi password.";
  const next = "Open the link to see your temporary password. It is shown once. Sign in with it, then choose your own password and set up two-step sign-in with any authenticator app.";
  const text = `${intro}\n\n${next}\n\nSee your password: ${link}\n\nEnvi never asks for your password by email. The link works once and expires in 7 days.`;
  return {
    to,
    subject: moved ? "Your Envi password" : "Your new Envi password link",
    text,
    html: layout({
      preheader: "Your temporary password is one click away. The link works once.",
      title: moved ? "Your secrets now have their own keys" : "Your password link",
      highlight: moved ? "keys" : "password",
      body: [escapeHtml(intro), escapeHtml(next)],
      button: { href: link, label: "See your password" },
      after: ["The link works once and expires in 7 days. Envi never asks for your password by email.", fallbackLink(link)],
      footer: moved ? "Sent once to everyone with an Envi account, for the move to password-protected keys." : "You asked for this link on the Envi sign-in page.",
    }),
  };
}
