import type { Message } from "../mail";
import { escapeHtml, hostOf } from "./html";
import { layout } from "./layout";

// The sender name ("Haki from Envi") comes from RESEND_FROM.
export function welcomeEmail(to: string, webUrl: string, docsUrl: string): Message {
  const web = (webUrl.trim() || "https://cloud.envisecrets.com").replace(/\/+$/, "");
  const docs = (docsUrl.trim() || "https://docs.envisecrets.com").replace(/\/+$/, "");
  return {
    to,
    subject: "You're home — a note from Haki at Envi",
    text: text(web, docs),
    html: html(web, docs),
    headers: { "List-Unsubscribe": `<mailto:unsubscribe@${hostOf(web)}?subject=unsubscribe>` },
  };
}

function text(web: string, docs: string) {
  return `Hey,

You're home.

I'm Haki. I built Envi, and I wanted to say thanks for signing up.

Envi keeps your environment secrets encrypted, scoped to the people who
should see them, and out of the places they usually end up: a chat
thread, someone's downloads folder, a commit nobody noticed.

The idea is that your secrets never sit on anyone's laptop as a file.
You pull them into the process that needs them, for exactly as long as
it runs, and nothing is left behind afterwards.

Your dashboard is ready whenever you are:
${web}

The docs walk through the first few minutes:
${docs}

If something is broken or confusing, just reply. It comes to me.

I hope you stay.

Haki
Envi
`;
}

// The layout's card holds Haki's note; replying reaches him.
function html(web: string, docs: string) {
  return layout({
    preheader: "Thanks for signing up. A short note from the person who built Envi.",
    title: "You're home.",
    highlight: "home",
    body: [
      "I&rsquo;m Haki. I built Envi, and I wanted to say thanks for signing up. This is a real address: replying reaches me.",
      "Envi keeps your environment secrets encrypted, scoped to the people who should see them, and out of the places they usually end up: a chat thread, someone&rsquo;s downloads folder, a commit nobody noticed.",
      "The idea is that your secrets never sit on anyone&rsquo;s laptop as a file. You pull them into the process that needs them, for exactly as long as it runs, and nothing is left behind afterwards.",
    ],
    button: { href: web, label: "Open your dashboard" },
    after: [
      `The <a href="${escapeHtml(docs)}" style="color:#404040;">docs</a> walk through the first few minutes. If something is broken or confusing, just reply.`,
      `I hope you stay.<br><span style="color:#000;font-weight:600;">Haki</span>`,
    ],
    footer: "You received this once, because you created an Envi account. No list, no newsletter.",
    webUrl: web,
  });
}
