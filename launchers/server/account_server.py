"""Serve the original Tsuki release with an authenticated save endpoint."""

import argparse
import hashlib
import json
import re
import sqlite3
from contextlib import closing
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

import jwt

SAVE_PATH = "/api/account-save"
CLIENT_PATH = "/account-sync.js"
SAVE_KEYS = {"savestates", "settings"}
MAX_BYTES = 16 * 1024 * 1024
ENTRY = re.compile(r'<script type="module" crossorigin src="(/assets/[\w.-]+\.js)"></script>')


class SaveStore:
    def __init__(self, path):
        self.path = path
        with closing(sqlite3.connect(path)) as database, database:
            database.execute(
                "CREATE TABLE IF NOT EXISTS saves ("
                "account TEXT PRIMARY KEY, revision INTEGER NOT NULL, values_json TEXT NOT NULL)"
            )

    def read(self, account):
        with closing(sqlite3.connect(self.path)) as database:
            row = database.execute(
                "SELECT revision, values_json FROM saves WHERE account = ?", (account,)
            ).fetchone()
        return (row[0], json.loads(row[1])) if row else (0, {})

    def replace(self, account, expected, values):
        with closing(sqlite3.connect(self.path)) as database, database:
            database.execute("BEGIN IMMEDIATE")
            row = database.execute(
                "SELECT revision, values_json FROM saves WHERE account = ?", (account,)
            ).fetchone()
            revision = row[0] if row else 0
            if expected != etag(revision):
                current = json.loads(row[1]) if row else {}
                return revision if current == values else None
            revision += 1
            database.execute(
                "INSERT INTO saves VALUES (?, ?, ?) ON CONFLICT(account) DO UPDATE SET "
                "revision = excluded.revision, values_json = excluded.values_json",
                (account, revision, json.dumps(values, ensure_ascii=False)),
            )
        return revision


class AccessIdentity:
    def __init__(self, issuer, audience):
        self.issuer = issuer
        self.audience = audience
        self.keys = jwt.PyJWKClient(f"{issuer}/cdn-cgi/access/certs", timeout=5)

    def __call__(self, assertion):
        if not assertion or len(assertion) > 16000:
            raise jwt.InvalidTokenError("Missing or invalid Access assertion")
        key = self.keys.get_signing_key_from_jwt(assertion)
        claims = jwt.decode(
            assertion, key, algorithms=["RS256"], issuer=self.issuer, audience=self.audience,
            options={"require": ["iss", "aud", "exp", "sub"]},
        )
        if claims.get("type") != "app" or not claims.get("sub") or not claims.get("email"):
            raise jwt.InvalidTokenError("Expected a signed-in user")
        return hashlib.sha256(f"{self.issuer}\0{claims['sub']}".encode()).hexdigest()


def etag(revision):
    return f'"{revision}"'


def valid_values(values):
    if not isinstance(values, dict) or values.keys() - SAVE_KEYS:
        return False
    try:
        for key, raw in values.items():
            if not isinstance(raw, str):
                return False
            data = json.loads(raw)
            if not isinstance(data, dict):
                return False
            if key == "savestates" and not isinstance(data.get("saveStates"), list):
                return False
    except (ValueError, RecursionError):
        return False
    return True


def make_account_handler(static_handler, root, client, store, identity, origin):
    # This transforms only the trusted, versioned release HTML loaded from disk.
    root = root.resolve()
    index, count = ENTRY.subn(
        r'<script type="module" data-tsuki-entry="\1" src="/account-sync.js"></script>',
        (root / "index.html").read_text(),
    )
    if count != 1:
        raise ValueError("The release does not have exactly one recognized game entry")
    index = index.encode()
    hostname = urlsplit(origin).netloc

    class AccountHandler(static_handler):
        def _bytes(self, status, data, content_type, head=False, revision=None):
            self.close_connection = True
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Cache-Control", "private, no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "same-origin")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Connection", "close")
            if revision is not None:
                self.send_header("ETag", etag(revision))
            self.end_headers()
            if not head and data:
                try:
                    self.wfile.write(data)
                except (BrokenPipeError, ConnectionResetError, TimeoutError):
                    pass

        def _json(self, status, payload, revision=None):
            self._bytes(status, json.dumps(payload).encode(),
                        "application/json; charset=utf-8", revision=revision)

        def _account(self):
            if self.headers.get("Host") != hostname:
                self._json(403, {"error": "host"})
                return None
            if self.headers.get("Sec-Fetch-Site") not in (None, "same-origin", "none"):
                self._json(403, {"error": "origin"})
                return None
            try:
                account = identity(self.headers.get("Cf-Access-Jwt-Assertion"))
            except jwt.PyJWKClientConnectionError:
                self._json(503, {"error": "identity_service"})
                return None
            except jwt.PyJWTError:
                self._json(401, {"error": "sign_in"})
                return None
            expected = self.headers.get("X-Tsuki-Account")
            if (expected is not None or self.command == "PUT") and expected != account:
                self._json(409, {"error": "account_changed"})
                return None
            return account

        def _serve_game(self, head=False):
            path = unquote(urlsplit(self.path).path)
            if path == SAVE_PATH:
                if head:
                    self._bytes(405, b"", "application/json", head=True)
                    return
                account = self._account()
                if account is not None:
                    revision, values = store.read(account)
                    if self.headers.get("If-None-Match") == etag(revision):
                        self._bytes(304, b"", "application/json", revision=revision)
                    else:
                        self._json(200, {"account": account, "revision": revision, "values": values}, revision)
                return
            if path.startswith("/api/"):
                self._bytes(404, b"", "application/json", head=head)
                return
            if path == CLIENT_PATH:
                self._bytes(200, client, "text/javascript; charset=utf-8", head=head)
                return
            candidate = (root / path.lstrip("/")).resolve()
            if candidate.is_relative_to(root) and (
                path in ("/", "/index.html")
                or ("." not in Path(path).name and not candidate.is_file()
                    and not (candidate / "index.html").is_file())
            ):
                self._bytes(200, index, "text/html; charset=utf-8", head=head)
                return
            super()._serve(head_only=head)

        def do_GET(self):
            self._serve_game()

        def do_HEAD(self):
            self._serve_game(head=True)

        def do_PUT(self):
            if urlsplit(self.path).path != SAVE_PATH:
                self._json(404, {"error": "not_found"})
                return
            if self.headers.get("Origin") != origin:
                self._json(403, {"error": "origin"})
                return
            account = self._account()
            if account is None:
                return
            expected = self.headers.get("If-Match")
            if not expected or not re.fullmatch(r'"[0-9]{1,18}"', expected):
                self._json(428, {"error": "revision_required"})
                return
            if self.headers.get_content_type() != "application/json" or self.headers.get("Transfer-Encoding"):
                self._json(415, {"error": "json_required"})
                return
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                length = 0
            if not 0 < length <= MAX_BYTES:
                self._json(413, {"error": "save_size"})
                return
            try:
                self.connection.settimeout(10)
                payload = json.loads(self.rfile.read(length))
            except (ValueError, RecursionError, TimeoutError):
                self._json(400, {"error": "invalid_json"})
                return
            if not isinstance(payload, dict) or set(payload) != {"values"} or not valid_values(payload["values"]):
                self._json(400, {"error": "invalid_save"})
                return
            revision = store.replace(account, expected, payload["values"])
            if revision is None:
                self._json(412, {"error": "save_conflict"})
                return
            self._json(200, {"revision": revision}, revision)

    return AccountHandler


def main():
    from local_server import make_handler

    parser = argparse.ArgumentParser()
    parser.add_argument("--app-dir", type=Path, required=True)
    parser.add_argument("--state-dir", type=Path, required=True)
    parser.add_argument("--issuer", required=True)
    parser.add_argument("--audience", required=True)
    parser.add_argument("--origin", required=True)
    parser.add_argument("--port", type=int, default=18888)
    args = parser.parse_args()
    root = args.app_dir.resolve()
    handler = make_account_handler(
        make_handler(root), root, Path(__file__).with_name("account-sync.js").read_bytes(),
        SaveStore(args.state_dir / "saves.sqlite3"), AccessIdentity(args.issuer, args.audience), args.origin,
    )
    ThreadingHTTPServer(("127.0.0.1", args.port), handler).serve_forever()


if __name__ == "__main__":
    main()
