import type { Boxd } from "@boxd-sh/sdk/web";
import { hash } from "bcryptjs";
import { generateSecret } from "./utils";

export type Person = { email: string; role: "admin" | "contributor" };
export type Credentials = Person & { password: string };
export const source = "8cf08a716a33222cff9506891fb1365945c9569b";
export const phases = [
  "Create machine",
  "Prepare storage",
  "Build Envi",
  "Start services",
  "Verify instance",
];
export function validate(name: string, password: string, people: Person[]) {
  if (!/^[a-z][a-z0-9-]{1,30}[a-z0-9]$/.test(name))
    return "Use 3–32 lowercase letters, numbers or hyphens. Start with a letter and end with a letter or number.";
  if (password.length < 12 || new TextEncoder().encode(password).length > 72)
    return "Use at least 12 characters and at most 72 bytes for the admin password.";
  if (
    people[0]?.role !== "admin" ||
    people.some(
      (person) =>
        !/^\S+@[^\s@]+\.[^\s@]+$/.test(person.email) ||
        /[\x00-\x1f\x7f]/.test(person.email),
    )
  )
    return "Check each email address.";
  if (
    new Set(people.map((person) => person.email.trim().toLowerCase())).size !==
    people.length
  )
    return "Each person needs a unique email address.";
  return "";
}

export async function usersFile(users: Credentials[]) {
  const records: string[] = [];
  for (const user of users) {
    const digest = await hash(user.password, 12);
    records.push(
      `[[user]]\nemail = ${JSON.stringify(user.email)}\nrole = "${user.role}"\nhash = "${digest}"\n`,
    );
  }
  return records.join("\n");
}

export async function connect(key: string) {
  if (!key.trim().startsWith("bxd_")) throw new Error("Invalid key");
  const { Boxd } = await import("@boxd-sh/sdk/web");
  const client = new Boxd({ apiKey: key.trim(), maxRetries: 0 });
  const orgs = await client.orgs.list();
  if (!orgs.length) throw new Error("No organization");
  return { client, orgs };
}

export const install = `#!/bin/bash
set -euo pipefail
umask 077
cd /opt/envi
trap 'echo failed > status; rm -f download.tar.gz' ERR
echo 1 > status
docker compose version
mkdir src data
mv /home/boxd/.envi-setup/users.toml data/users.toml
chmod 600 data/users.toml
curl -fsSL --retry 3 https://github.com/shellhaki/envi/archive/${source}.tar.gz -o download.tar.gz
tar xzf download.tar.gz --strip-components=1 -C src
rm download.tar.gz
cp src/selfhost/compose{,.published}.yml .
install -m 755 src/selfhost/envi-instance /usr/local/bin/envi-instance
cat >.env <<CONFIG
ENVI_MODE=self-hosted
ENVI_RUNTIME=docker
ENVI_SOURCE_REF=${source}
ENVI_ENCRYPTION_KEY=$(openssl rand -hex 16)
ENVI_SESSION_SECRET=$(openssl rand -hex 32)
POSTGRES_PASSWORD=$(openssl rand -hex 16)
ENVI_WEB_URL=https://$1
ENVI_PUBLIC_API_URL=https://$2
ENVI_DOCS_URL=https://docs.envisecrets.com
ENVI_PLAIN_HTTP=0
ENVI_PROXY=external
PUBLISH_HOST=0.0.0.0
WEB_PORT=3000
API_PORT=8080
COMPOSE_FILE=/opt/envi/compose.yml:/opt/envi/compose.published.yml
COMPOSE_PROFILES=app
CONFIG
echo 2 > status
docker compose build api
docker compose build web
echo 3 > status
docker compose up -d --wait postgres redis
docker compose exec -T postgres psql -q -U envi envi -v ON_ERROR_STOP=1 <src/migrations/schema.sql
docker compose up -d api web
echo 4 > status
curl -fsS --retry 30 --retry-all-errors --retry-delay 2 http://localhost:8080/health >/dev/null
curl -fsS --retry 30 --retry-all-errors --retry-delay 2 http://localhost:3000/auth >/dev/null
curl -fsS --retry 10 --retry-all-errors --retry-delay 3 "https://$1/auth" >/dev/null
curl -fsS --retry 10 --retry-all-errors --retry-delay 3 "https://$2/health" >/dev/null
echo ready > status
`;

export async function deploy(
  client: Boxd,
  org: string,
  name: string,
  people: Person[],
  password: string,
  report: (phase: number, machine?: string) => void,
) {
  const issue = validate(name, password, people);
  if (issue) throw new Error(issue);
  const credentials = people.map((person, index) => ({
    ...person,
    password: index ? generateSecret(24) : password,
  }));
  const file = await usersFile(credentials);
  const machines = client.machines;
  const machine = await machines.create({
    org,
    name,
    isolated: true,
    shared: false,
    config: {
      vcpu: 1,
      memory: "4G",
      autoDestroyTimeout: 0,
      autoSuspendTimeout: 0,
    },
  });
  const id = machine.id;
  report(1, machine.name);
  await machines.waitUntilReady(id);
  const run = async (command: string[]) => {
    const result = await machines.exec(id, { command, timeout: 30000 });
    if (!result.success) throw new Error("Machine command failed");
    return result.stdout.trim();
  };
  await machines.proxies.setPort(id, 3000);
  await machines.proxies.create(id, "dashboard", 3000);
  await machines.proxies.create(id, "api", 8080);
  const routes = await machines.proxies.list(id);
  const dashboardDomain = routes.find(
    (route) => route.name === "dashboard" && route.port === 3000,
  )?.domain;
  const apiDomain = routes.find((route) => route.name === "api" && route.port === 8080)?.domain;
  if (!dashboardDomain || !apiDomain || ![dashboardDomain, apiDomain].every((domain) => /^[a-z0-9.-]+$/i.test(domain)))
    throw new Error("No HTTPS routes");
  await run([
    "bash",
    "-ec",
    "mkdir -m 700 /home/boxd/.envi-setup && sudo mkdir -m 700 /opt/envi",
  ]);
  await machines.files.upload(id, "/home/boxd/.envi-setup/users.toml", file);
  await machines.files.upload(id, "/home/boxd/.envi-setup/install.sh", install);
  await run([
    "sudo",
    "systemd-run",
    "--unit=envi-install",
    "/bin/bash",
    "/home/boxd/.envi-setup/install.sh",
    dashboardDomain,
    apiDomain,
  ]);
  const deadline = Date.now() + 30 * 60 * 1000;
  let missed = 0;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 4000));
    let status: string;
    try {
      status = await run(["sudo", "cat", "/opt/envi/status"]);
    } catch {
      if (++missed >= 5) throw new Error("Cannot read installation status");
      continue;
    }
    missed = 0;
    if (status === "ready")
      return { web: dashboardDomain, api: apiDomain, credentials: credentials.slice(1) };
    if (!/^[1-4]$/.test(status)) throw new Error("Setup failed");
    report(Number(status));
  }
  throw new Error("Timed out");
}
