// Posts for envisecrets.com/blog, newest first. A post is plain sections of paragraphs and lists, so it
// needs no Markdown parser; `code` spans are the only formatting.

export type Block = string | { list: string[] };
export type Section = { heading?: string; blocks: Block[] };
export type Post = {
  slug: string;
  date: string; // YYYY-MM-DD
  title: string;
  summary: string;
  author: string;
  sections: Section[];
};

export const POSTS: Post[] = [
  {
    slug: "secrets-that-outlast-quantum-computers",
    date: "2026-12-24",
    title: "Your secrets are now sealed against quantum computers",
    summary: "The computer that breaks today's encryption doesn't exist yet. The copies it would open can be taken now. Here is what we found in our own code, what we changed, and what is left.",
    author: "The Envi team",
    sections: [
      {
        blocks: [
          "A database password can stay the same for years. Someone who steals an encrypted copy of it today doesn't have to break the encryption today. They can keep the copy and wait.",
          "What they would be waiting for is a large quantum computer. Nobody has built one that can do this, and nobody knows when one will exist. But a secret stolen now is still a secret then, so the time to change the lock is before, not after.",
          "We've changed ours. You don't need to do anything, except update the CLI if you use it.",
        ],
      },
      {
        heading: "What a quantum computer would break",
        blocks: [
          "Less than you might think. Encryption comes in two kinds, and only one of them is in trouble.",
          { list: [
            "One key that locks and unlocks. Your values are locked this way, with AES-256. A quantum computer makes guessing the key somewhat easier, and 256 bits leaves plenty of room. Nothing to change.",
            "A public key that locks, and a private key that unlocks. This is how we give each person their own copy of an environment's key. We used X25519 for it, which is excellent against the computers of today. A large quantum computer could work out the private key from the public one.",
          ] },
          "So the values were locked well, but the keys to them were handed out in boxes that might not hold forever.",
        ],
      },
      {
        heading: "First, a list",
        blocks: [
          "You can't replace what you don't know you have. Before touching any code, we wrote down every place Envi uses cryptography: what it does, what it protects, and how long that has to stay secret. This is called a cryptography bill of materials.",
          "Then we sorted it. Stored keys came first, because a stolen copy of those can wait for years. Signatures came later, because forging one needs the quantum computer on the day itself. The list also brought some good news: connections to our websites and API already used post-quantum key exchange.",
          "It turned up an ordinary bug too. The CLI and our API disagreed on the name of one field, so a CLI signed in through the browser couldn't open secrets on your own machine. That is fixed.",
        ],
      },
      {
        heading: "What we changed",
        blocks: [
          { list: [
            "Two locks instead of one. Keys are now sealed with X-Wing, which combines X25519 with ML-KEM-768, a method standardised by NIST in 2024. An attacker has to break both. If a flaw is ever found in the newer one, you are still as safe as you were before.",
            "A new key for you. It is made the next time you use Envi, and your old public key is removed. Your password, your recovery key and your API keys all still work.",
            "A new key for every environment. Putting the same key in a better box would leave it exposed in any older copy of our database. So we made new ones, and encrypted every version of every value again.",
          ] },
          "The boxes are bigger. One that took 92 bytes now takes 1,188. You won't notice: sealing or opening one takes about a thousandth of a second.",
        ],
      },
      {
        heading: "What this does not do",
        blocks: [
          { list: [
            "It can't reach back in time. If someone had already copied our database, that copy keeps its old locks. If a secret must stay safe for decades, change it: that is the only thing that makes every old copy worthless.",
            "It isn't finished. Signatures, such as the ones on app updates, still use today's methods, and so do some short steps during sign-in. They are next on our list.",
            "It isn't end-to-end encryption. While our API handles one of your requests, it still sees the keys that request needs.",
            "It hasn't been audited from outside. We tested our two implementations against the published examples and against each other, but that is our own work. X-Wing itself is still a draft standard, so every box is labelled, and we can move to a newer version when there is one.",
          ] },
        ],
      },
      {
        heading: "What about Vault and Authenticator?",
        blocks: [
          "What they store was already fine. Your passwords and sign-in codes are locked with keys that never leave your devices, and there is no public key for a quantum computer to work from.",
        ],
      },
      {
        heading: "What you need to do",
        blocks: [
          { list: [
            "Nothing, if you only use the website.",
            "If you use the CLI, run `envi update now`. Older versions can still read your secrets, but can't change them.",
            "If you run Envi yourself, follow the steps in `docs/POST-QUANTUM.md`.",
          ] },
          "The full list, the plan and the code are all in our public repository. If you find something we missed, please tell us.",
        ],
      },
    ],
  },
  {
    slug: "one-key-was-too-few",
    date: "2026-12-10",
    title: "One key was too few: how we've changed the way Envi protects your secrets",
    summary: "Until today, every secret in Envi Cloud was encrypted with one server key. We should have done better from the start. Here is what was wrong, what we've changed, and what you need to do.",
    author: "The Envi team",
    sections: [
      {
        blocks: [
          "Envi exists to keep your secrets safer than a `.env` file passed around in chat. We have to be honest about something: the way we encrypted them was weaker than it should have been, and weaker than many of you probably assumed.",
          "This post explains what was wrong, what we've built to fix it, the limits that remain, and the few things you need to do.",
        ],
      },
      {
        heading: "What was wrong",
        blocks: [
          "Every secret value, and every earlier version of it, was encrypted with AES-256-GCM before it reached our database. That part was sound. The problem was the key: there was exactly one, for every secret of every customer, kept in the API server's configuration.",
          "That meant a copy of our database on its own was useless, but a copy of the database together with that one key opened everything, for everyone. So did anyone at Envi with access to both. Sign-in was an emailed code and nothing else, so whoever could read your inbox could sign in as you.",
          "We treated \"encrypted at rest\" as the end of the job. It isn't. A single key that opens everything is a single point of failure, and we didn't take that seriously enough when we built Envi. That's on us.",
          "We know of no incident in which that key or our database was exposed. We're telling you because you deserve to know how your secrets were protected, not only how they are protected now.",
        ],
      },
      {
        heading: "What we've changed",
        blocks: [
          { list: [
            "Passwords that never leave your device. Your browser, the CLI and the Mac app run Argon2id (64 MiB of memory, 3 passes) over your password. They send us two keys derived from the result: one that proves it's you, of which we keep only a hash, and one that unlocks your key for the session, which we never store.",
            "A key pair for every person. Your private key is stored only wrapped by the key from your password, plus a second copy wrapped by a recovery key that only you hold.",
            "A key for every environment. Each environment, and each project's key-value store, now has its own data key. It is stored only sealed to the public key of each person with access, and wrapped for each service token. Every value is also bound to its environment and name, so it can't be moved onto another row.",
            "Sessions that carry your key, not our database. When you sign in, your key travels with your session, wrapped by keys derived from your own tokens. Our database holds only copies it cannot open. Signing out deletes them.",
            "Sign-in in steps. Your password, then a code we email you, every time, then a code from your authenticator app once you turn on two-step sign-in. A stolen password, or a stolen inbox, is no longer enough on its own.",
          ] },
          "During the move, every data key also has an escrow copy under the old server key, so nobody is locked out before they've set a password. At the switch-over, on December 16, 2026, we delete every escrow copy and remove the old key from our servers. From then on there is no single key that opens everything, and a copy of our database, even together with everything in our server's configuration, decrypts nothing.",
        ],
      },
      {
        heading: "What this does not protect against",
        blocks: [
          "This is not end-to-end (\"zero-knowledge\") encryption, and we won't call it that. While our API handles one of your requests, it sees the keys that request needs: that is what lets the dashboard, the CLI and CI keep working the way they do. Someone who took over our running servers could see the keys of people using Envi at that time.",
          "End-to-end encryption, where even our running servers never see your keys, is the next step. Most of what it needs, the key pairs, the envelopes and the per-environment keys, is now in place.",
        ],
      },
      {
        heading: "What you need to do",
        blocks: [
          "Do this before December 16, 2026, the switch-over. After that date we can no longer restore access to an account still on its temporary password.",
          { list: [
            "Look for an email titled \"Your Envi password\". Its link shows a temporary password once, works once and expires in 7 days. If you can't find it, type your email on the sign-in page and choose \"email me one\".",
            "Sign in with your email and the temporary password. Envi then asks you to choose your own password: save the recovery key it shows somewhere safe, such as a password manager or a printout. It is the only way back to your secrets if you forget your password; we can't reset it for you.",
            "Then turn on two-step sign-in with any authenticator app (Google Authenticator, 1Password, Aegis, Authy and others), then save your recovery key. Envi asks for both before the dashboard.",
            "Update the CLI with `envi update now`, then sign in again with `envi`.",
            "CI and servers: service tokens keep working. A token picks up its new key the first time it's used, so make sure each one runs at least once before December 16, or create a new one.",
          ] },
          "Everyone was signed out once, when we moved the data. You can turn on \"remember devices\" in Settings so a browser or terminal that passed every step skips the authenticator code for 30 days. The emailed code is still asked for every time.",
        ],
      },
      {
        heading: "If you forget your password",
        blocks: [
          "With your recovery key, reset it from the sign-in page and keep everything. Without it, you get a new key: your teammates share each project with you again the next time they open it, but secrets that only you could open are lost. We'd rather tell you that plainly now than have you find out later.",
        ],
      },
      {
        heading: "Self-hosting Envi",
        blocks: [
          "A self-hosted instance still uses one server key until you move it. The same script we ran is in the repository, `server/scripts/reencrypt.ts`, with a dry run, a single-environment trial, a verify step and the switch-over. Self-hosted instances with a users file keep their own password sign-in.",
        ],
      },
      {
        blocks: [
          "Questions or worries? Reply to the email, or open an issue on GitHub. Thank you for trusting us with your secrets; we intend to deserve it.",
        ],
      },
    ],
  },
];

export const postBySlug = (slug: string) => POSTS.find((p) => p.slug === slug);
