#!/usr/bin/env python3
"""Deliberately vulnerable demo API for Envi Sandbox proof replay. Never deploy.

Each endpoint holds one planted bug that a proof in proofs/ reproduces. The
bugs are the eval set: a replay passes only when every proof reproduces.
"""
import json
import os
import sqlite3
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

DB = "/data/demo.db"
PORT = int(os.environ.get("PORT", "8077"))


def seed():
    os.makedirs(os.path.dirname(DB), exist_ok=True)
    db = sqlite3.connect(DB)
    db.execute("CREATE TABLE IF NOT EXISTS users(name TEXT PRIMARY KEY, token TEXT, balance_cents INTEGER)")
    db.execute("CREATE TABLE IF NOT EXISTS notes(id INTEGER PRIMARY KEY, owner TEXT, body TEXT)")
    if db.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 0:
        db.execute("INSERT INTO users VALUES ('alice', 'token-alice', 5000)")
        db.execute("INSERT INTO users VALUES ('bob', 'token-bob', 5000)")
        db.execute("INSERT INTO notes VALUES (1, 'alice', 'Alice''s deploy checklist')")
        db.execute("INSERT INTO notes VALUES (2, 'bob', 'Bob''s note: rotate the db password')")
        db.commit()
    db.close()


def connect():
    db = sqlite3.connect(DB, check_same_thread=False)
    db.execute("PRAGMA journal_mode=WAL")
    db.execute("PRAGMA busy_timeout = 5000")
    return db


class Handler(BaseHTTPRequestHandler):
    server_version = "Demo/1"

    def log_message(self, *args):
        pass

    def send_json(self, status, obj):
        body = json.dumps(obj).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def bearer(self):
        auth = self.headers.get("Authorization", "")
        if not auth.startswith("Bearer "):
            return None
        token = auth[len("Bearer "):]
        row = connect().execute("SELECT name FROM users WHERE token = ?", (token,)).fetchone()
        return row[0] if row else None

    def do_GET(self):
        url = urlparse(self.path)
        if url.path == "/healthz":
            self.send_json(200, {"ok": True})
        elif url.path == "/me":
            user = self.bearer()
            if not user:
                self.send_json(401, {"error": "sign in first. Run: envi auth"})
                return
            row = connect().execute("SELECT balance_cents FROM users WHERE name = ?", (user,)).fetchone()
            self.send_json(200, {"user": user, "balance_cents": row[0]})
        elif url.path.startswith("/notes/"):
            user = self.bearer()
            if not user:
                self.send_json(401, {"error": "sign in first. Run: envi auth"})
                return
            try:
                note_id = int(url.path[len("/notes/"):])
            except ValueError:
                self.send_json(400, {"error": "note id is a number"})
                return
            # BUG F-001: no ownership check; any signed-in user reads any note.
            row = connect().execute("SELECT id, owner, body FROM notes WHERE id = ?", (note_id,)).fetchone()
            if not row:
                self.send_json(404, {"error": "no such note"})
                return
            self.send_json(200, {"id": row[0], "owner": row[1], "body": row[2]})
        elif url.path == "/admin/users":
            # BUG F-002: no auth check at all on the admin listing.
            rows = connect().execute("SELECT name, balance_cents FROM users").fetchall()
            self.send_json(200, {"users": [{"name": r[0], "balance_cents": r[1]} for r in rows]})
        elif url.path == "/search":
            q = parse_qs(url.query).get("q", [""])[0]
            # BUG F-003: the query is concatenated into SQL.
            rows = connect().execute(
                "SELECT id, owner, body FROM notes WHERE body LIKE '%%%s%%'" % q).fetchall()
            self.send_json(200, {"notes": [{"id": r[0], "owner": r[1], "body": r[2]} for r in rows]})
        elif url.path == "/debug":
            # BUG F-004: a leftover debug endpoint dumps the environment,
            # including the secret the stack was booted with.
            self.send_json(200, {"env": dict(os.environ)})
        else:
            self.send_json(404, {"error": "no such route"})

    def do_POST(self):
        url = urlparse(self.path)
        if url.path != "/transfer":
            self.send_json(404, {"error": "no such route"})
            return
        user = self.bearer()
        if not user:
            self.send_json(401, {"error": "sign in first. Run: envi auth"})
            return
        try:
            params = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
            to, amount = params["to"], int(params["amount_cents"])
        except (ValueError, KeyError, TypeError):
            self.send_json(400, {"error": "send {\"to\": <name>, \"amount_cents\": <number>}"})
            return
        db = connect()
        balance = db.execute("SELECT balance_cents FROM users WHERE name = ?", (user,)).fetchone()[0]
        if amount <= 0 or amount > balance:
            self.send_json(400, {"error": "amount must be between 1 and your balance"})
            return
        # BUG F-005: read, sleep, then write with no lock or transaction, so
        # parallel transfers all spend the same balance. The sleep only widens
        # the window so the proof replays reliably.
        time.sleep(0.2)
        db.execute("UPDATE users SET balance_cents = balance_cents - ? WHERE name = ?", (amount, user))
        db.execute("UPDATE users SET balance_cents = balance_cents + ? WHERE name = ?", (amount, to))
        db.commit()
        left = db.execute("SELECT balance_cents FROM users WHERE name = ?", (user,)).fetchone()[0]
        self.send_json(200, {"from_balance_cents": left})


if __name__ == "__main__":
    seed()
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
