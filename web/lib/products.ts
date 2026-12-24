// The products on the home page, in the header and in the footer. Set `live` when one is released.
export const PRODUCTS = [
  { id: "vault", name: "Vault", href: "/vault", line: "Passwords, cards and phrases only you can open", live: true },
  { id: "authenticator", name: "Authenticator", href: "/authenticator", line: "Sign-in codes that fill themselves in", live: true },
  { id: "secrets", name: "Secrets", href: "/secrets", line: "API keys for your team and your agents", live: true },
] as const;

export type ProductId = (typeof PRODUCTS)[number]["id"];
