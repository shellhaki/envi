// Generate invitation links from configured Vault origins.
import type { Config } from "../config";

export function vaultLink(config: Pick<Config, "vaultUrl">, path: string) {
  return new URL(path, config.vaultUrl ?? "https://cloud.envisecrets.com").href;
}
