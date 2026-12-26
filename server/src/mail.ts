// Message is one email. Fill in both text and html; text-only mail is more likely to be marked as spam.
export type Message = {
  to: string;
  subject: string;
  text: string;
  html: string;
  headers?: Record<string, string>;
};

export interface Mailer {
  send(message: Message): Promise<void>;
  // sendMany sends one message per recipient and returns how many failed.
  sendMany(messages: Message[]): Promise<number>;
}

// noMailer drops every message, for an instance with no email provider.
export const noMailer: Mailer = {
  async send() {},
  async sendMany() {
    return 0;
  },
};

// resendMailer sends through the Resend API. A single send tries up to three times.
export function resendMailer(apiKey: string, from: string): Mailer {
  const post = async (path: string, body: unknown) => {
    if (!apiKey) throw new Error("RESEND_API_KEY is required");
    if (!from) throw new Error("RESEND_FROM is required");
    let response: Response;
    try {
      response = await fetch(`https://api.resend.com${path}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch (err) {
      throw new Error(`connect to Resend: ${(err as Error).message}`);
    }
    if (response.status >= 300) throw new Error(`Resend API error (${response.status}): ${(await response.text()).slice(0, 65536)}`);
  };
  const toResend = (message: Message) => ({
    from,
    to: [message.to],
    subject: message.subject,
    text: message.text,
    html: message.html,
    ...(message.headers && Object.keys(message.headers).length > 0 ? { headers: message.headers } : {}),
  });

  return {
    async send(message) {
      let lastError: unknown;
      for (const wait of [0, 1000, 3000]) {
        await sleep(wait);
        try {
          return await post("/emails", toResend(message));
        } catch (err) {
          lastError = err;
        }
      }
      throw lastError;
    },
    async sendMany(messages) {
      let failed = 0;
      for (let i = 0; i < messages.length; i += 100) {
        const chunk = messages.slice(i, i + 100);
        try {
          await post("/emails/batch", chunk.map(toResend));
        } catch (err) {
          // Resend refuses a whole batch for one bad address, so each message is tried on its own.
          console.error(`batch send failed, sending one by one: ${(err as Error).message}`);
          for (const message of chunk) {
            try {
              await post("/emails", toResend(message));
            } catch {
              failed++;
            }
            await sleep(600); // Resend allows a few requests a second
          }
        }
      }
      return failed;
    },
  };
}

const sleep = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));
