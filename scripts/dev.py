"""Run Envi locally without sourcing a deployment environment."""
from http.server import BaseHTTPRequestHandler, HTTPServer
import os
from pathlib import Path
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import time
from threading import Thread
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / ".envi/dev"
HOST = "127.0.0.1"
API = f"http://{HOST}:8080"
WEB = "http://localhost:3000"
# Keep credentials inherited by make out of both processes.
BASE = {k: os.environ[k] for k in ("PATH", "HOME", "USER", "LANG", "TMPDIR", "TERM") if k in os.environ}
children = []


def start(command, cwd, env):
    child = subprocess.Popen(command, cwd=cwd, env={**BASE, **env}, start_new_session=True)
    children.append(child)
    return child


def stop():
    for child in reversed(children):
        try:
            os.killpg(child.pid, signal.SIGTERM)
            child.wait(timeout=6)
        except ProcessLookupError:
            pass
        except subprocess.TimeoutExpired:
            os.killpg(child.pid, signal.SIGKILL)
            child.wait()


def check_children():
    for child in children:
        if child.poll() is not None:
            raise SystemExit(f"{child.args[0]} stopped (exit {child.returncode})")


def wait_for(port):
    for _ in range(200):
        check_children()
        try:
            with socket.create_connection((HOST, port), timeout=0.1):
                return
        except OSError:
            time.sleep(0.1)
    raise SystemExit(f"Timed out waiting for localhost:{port}")


def variables():
    path = DATA / ".dev.vars"
    if not path.exists():
        if (DATA / "pgdata/PG_VERSION").exists():
            raise SystemExit("Restore .envi/dev/.dev.vars for this database.")
        with path.open("x") as out:
            for key in ("POSTGRES_PASSWORD", "REDIS_PASSWORD", "ENVI_ENCRYPTION_KEY",
                        "ENVI_SESSION_SECRET", "DEV_PASSWORD"):
                print(f"{key}={secrets.token_hex(16)}", file=out)
    values = {}
    for line in path.read_text().splitlines():
        if line.strip() and not line.lstrip().startswith("#"):
            key, _, value = line.partition("=")
            values[key.strip()] = value.strip()
    return values



def vercel_callback_bridge():
    class Callback(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass  # The query contains a one-time authorization code.

        def do_GET(self):
            parsed = urlsplit(self.path)
            if parsed.path != "/vercel/callback" or self.headers.get("Host") != "localhost:8765":
                self.send_error(404)
                return
            self.send_response(303)
            self.send_header("Location", WEB + "/vercel/callback?" + parsed.query)
            self.send_header("Cache-Control", "no-store")
            self.send_header("Referrer-Policy", "no-referrer")
            self.end_headers()

    server = HTTPServer((HOST, 8765), Callback)
    Thread(target=server.serve_forever, daemon=True).start()


def database(values):
    pg = DATA / "pgdata"
    env = {**BASE, "PGHOST": HOST, "PGPORT": "55432", "PGUSER": "envii",
           "PGDATABASE": "postgres", "PGPASSWORD": values["POSTGRES_PASSWORD"]}
    if not (pg / "PG_VERSION").exists():
        subprocess.run(["initdb", "-D", pg, "-U", "envii", "-A", "scram-sha-256",
                        "--pwfile=/dev/stdin", "--encoding=UTF8", "--locale=C"],
                       input=env["PGPASSWORD"] + "\n", text=True, check=True, env=BASE)
    start(["postgres", "-D", pg, "-h", HOST, "-p", "55432", "-k", "", "-c", "log_min_messages=warning"], DATA, {})
    wait_for(55432)
    sql = ["psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1"]
    # Fresh databases use the canonical snapshot. Apply only later migrations
    # on subsequent starts, recording the version in the same transaction.
    files = sorted((ROOT / "migrations").glob("[0-9]*.sql"))
    def query(statement):
        return subprocess.check_output(sql + ["-c", statement], text=True, env=env).strip()

    query("CREATE TABLE IF NOT EXISTS envi_dev_migrations (version integer PRIMARY KEY)")
    current = query("SELECT max(version) FROM envi_dev_migrations")
    pending = files if current else [ROOT / "migrations/schema.sql"]
    for migration in pending:
        version = int((migration if current else files[-1]).name.split("_")[0])
        if current and version <= int(current):
            continue
        subprocess.run(sql + ["-1", "-f", migration, "-c",
                              f"INSERT INTO envi_dev_migrations VALUES ({version})"],
                       env=env, check=True)
    return f"postgres://envii:{env['PGPASSWORD']}@{HOST}:55432/postgres"


def api(values):
    db = database(values)
    conf = DATA / "redis.conf"
    conf.write_text(f"bind {HOST}\nport 56379\nrequirepass {values['REDIS_PASSWORD']}\nsave \"\"\nloglevel warning\n")
    start(["redis-server", conf], DATA, {})
    wait_for(56379)
    serve_api(values, db)


def serve_api(values, db):
    users = DATA / "users.toml"
    email = values.get("DEV_EMAIL", "dev@example.test")
    if not users.exists():
        users.write_text(f'[[user]]\nemail = "{email}"\nrole = "admin"\n'
                         f'password = "{values["DEV_PASSWORD"]}"\n')
    integration = {name: values.get(name, "") for name in (
        "VERCEL_CLIENT_ID", "VERCEL_CLIENT_SECRET", "VERCEL_INTEGRATION_SLUG",
        "VERCEL_DASHBOARD_TEAM", "VERCEL_REDIRECT_URL", "ENVI_VERCEL_SYNC_KEY")}
    if integration["VERCEL_CLIENT_ID"] and integration["VERCEL_CLIENT_SECRET"]:
        if not integration["ENVI_VERCEL_SYNC_KEY"]:
            integration["ENVI_VERCEL_SYNC_KEY"] = secrets.token_hex(32)
            with (DATA / ".dev.vars").open("a") as out:
                print(f'\nENVI_VERCEL_SYNC_KEY={integration["ENVI_VERCEL_SYNC_KEY"]}', file=out)
        if integration["VERCEL_REDIRECT_URL"] == "http://localhost:8765/vercel/callback":
            vercel_callback_bridge()
    start(["bun", "--no-env-file", "--watch", "src/server.ts"], ROOT / "server", {
        "DATABASE_URL": db, "REDIS_URL": f"redis://:{values['REDIS_PASSWORD']}@{HOST}:56379",
        "ENVI_ENCRYPTION_KEY": values["ENVI_ENCRYPTION_KEY"], "ENVI_USERS_FILE": str(users),
        "ENVI_API_HOST": HOST, "ENVI_WEB_URL": WEB, "ENVIRONMENT": "development",
        "ENVI_AGENT_ENDPOINTS": values.get("ENVI_AGENT_ENDPOINTS", ""),
        **integration,
    })
    wait_for(8080)
    print(f"Local sign-in: {email} (initial DEV_PASSWORD in .envi/dev/.dev.vars)", flush=True)


def main(mode):
    os.umask(0o077)
    DATA.mkdir(mode=0o700, parents=True, exist_ok=True)
    tools = ["bun", "node"] if mode != "api" else ["bun"]
    ports = [3000] if mode != "api" else []
    if mode != "web":
        tools += ["postgres", "initdb", "psql", "redis-server"]
        ports += [55432, 56379, 8080]
    for tool in tools:
        if not shutil.which(tool):
            raise SystemExit(f"Install {tool} and add it to PATH.")
    for port in ports:
        host = "localhost" if port == 3000 else HOST
        for family, kind, _, _, address in socket.getaddrinfo(host, port, type=socket.SOCK_STREAM):
            with socket.socket(family, kind) as sock:
                if sock.connect_ex(address) != 0:
                    continue
                raise SystemExit(f"Local port {port} is already in use.")
    values = variables()
    if mode != "web":
        api(values)
    if mode != "api":
        print(f"Dashboard: {WEB}/dashboard", flush=True)
        start(["node", "node_modules/next/dist/bin/next", "dev", "--webpack",
               "--hostname", "localhost", "--port", "3000"], ROOT / "web", {
            "ENVI_LOCAL_DEV": "1", "ENVI_API_URL": API, "ENVI_SESSION_SECRET": values["ENVI_SESSION_SECRET"],
            "NEXT_PUBLIC_SITE_URL": WEB, "NEXT_PUBLIC_ENVI_VAULT_URL": "http://vault.localhost:3000",
        })
    while True:
        check_children()
        time.sleep(0.3)


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    try:
        main(sys.argv[1])
    except KeyboardInterrupt:
        pass
    finally:
        stop()
