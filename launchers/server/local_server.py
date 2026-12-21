#!/usr/bin/env python3
"""Zero-dependency high-performance Python 3 local HTTP/1.1 server for Tsukihime Remaster All-Ages Offline Edition.

Optimized for iOS (a-Shell), Android (Termux), macOS, Linux, and Windows:
- Persistent HTTP/1.1 Keep-Alive + TCP_NODELAY (eliminates per-file TCP/thread storms on mobile)
- On-the-fly Gzip compression with bounded RAM LRU cache for JS/CSS/JSON/TXT (65-80% smaller payloads)
- Immutable browser caching + ETag / 304 Not Modified on media/WASM/JS assets (zero re-fetch)
- 256 KB buffered streaming + HTTP 206 Range requests for smooth seeking
- Fixed port 18888 so browser localStorage saves persist across restarts
- Optional --lan mode (0.0.0.0:18888) for smooth Wi-Fi streaming from PC/Mac to iPhone/iPad/Android
"""

from __future__ import annotations

import argparse
import gzip
import json
import mimetypes
import os
import posixpath
import re
import shutil
import socket
import subprocess
import sys
import threading
import urllib.parse
import webbrowser
from collections import OrderedDict
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

EXTRA_MIMES = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
    ".webp": "image/webp",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".svg": "image/svg+xml",
    ".woff2": "font/woff2",
    ".ogg": "audio/ogg",
    ".webm": "audio/webm",
    ".m4a": "audio/mp4",
    ".wasm": "application/wasm",
}

IMMUTABLE_EXTS = frozenset({
    ".ogg", ".m4a", ".webm", ".webp", ".png", ".jpg", ".jpeg", ".svg", ".woff2", ".wasm",
})
COMPRESSIBLE_EXTS = frozenset({
    ".html", ".js", ".mjs", ".css", ".json", ".txt", ".svg",
})
IMMUTABLE_PREFIXES = ("assets/", "remake-assets/", "remake-voice/", "static/", "bilingual/", "icons/", "res/")
CHUNK_SIZE = 262144  # 256 KB: serves typical .ogg/.webp in a single read/write syscall
GZIP_MIN_BYTES = 1024
GZIP_CACHE_MAX_ENTRIES = 64
RAW_CACHE_MAX_FILE_BYTES = 512 * 1024  # Cache hot JS/CSS/JSON/TXT/CG/sprite files <= 512 KB in RAM
RAW_CACHE_MAX_TOTAL_BYTES = 24 * 1024 * 1024  # Bounded 24 MB RAM cache (bypasses slow Android /sdcard FUSE!)
PATH_CACHE_MAX_ENTRIES = 4096


def is_termux_env() -> bool:
    return bool(
        os.environ.get("TERMUX_VERSION")
        or "/com.termux/" in sys.prefix
        or "/com.termux/" in os.environ.get("PREFIX", "")
    )


def is_android_slow_fuse(path: Path) -> bool:
    p = str(path).replace("\\", "/").lower()
    return p.startswith("/sdcard/") or p.startswith("/storage/emulated/") or "/storage/shared/" in p


def acquire_termux_wakelock() -> bool:
    if not is_termux_env():
        return False
    wl = shutil.which("termux-wake-lock")
    if not wl:
        return False
    try:
        subprocess.run([wl], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=3, check=False)
        return True
    except Exception:
        return False


def release_termux_wakelock() -> None:
    wl = shutil.which("termux-wake-unlock")
    if not wl:
        return
    try:
        subprocess.run([wl], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=2, check=False)
    except Exception:
        pass


def is_ios_ashell_env() -> bool:
    if sys.platform == "ios":
        return True
    p = f"{sys.executable} {os.getcwd()} {os.environ.get('HOME', '')}".lower()
    return "/private/var/mobile/containers/" in p or "/var/mobile/containers/" in p or "a-shell" in p


def probe_port(host: str, port: int) -> tuple[bool, bool]:
    """Return (port_open, is_tsuki_server)."""
    check_host = "127.0.0.1" if host in ("0.0.0.0", "") else host
    try:
        with socket.create_connection((check_host, port), timeout=0.35) as s:
            s.settimeout(0.5)
            try:
                s.sendall(b"GET /api/ping HTTP/1.0\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n")
                resp = s.recv(512)
                return True, (b"tsukiLocalServer" in resp)
            except OSError:
                return True, False
    except OSError:
        return False, False


def _is_usable_lan_ip(ip: str) -> bool:
    parts = ip.split(".")
    if len(parts) != 4:
        return False
    try:
        a, b, c, d = (int(x) for x in parts)
    except ValueError:
        return False
    if a in (0, 127):
        return False
    # Skip link-local (169.254.*), Clash/Mihomo TUN fake-IP (198.18.0.0/15), CGNAT/Tailscale (100.64.0.0/10)
    if a == 169 and b == 254:
        return False
    if a == 198 and b in (18, 19):
        return False
    if a == 100 and 64 <= b <= 127:
        return False
    return True


def _lan_ip_priority(ip: str) -> int:
    parts = ip.split(".")
    last_octet = int(parts[3]) if len(parts) == 4 and parts[3].isdigit() else 0
    # Virtual host-only adapters (VirtualBox 192.168.56.1, VMware/ICS 192.168.137.1, Docker/WSL 172.x.0.1)
    # almost always assign .1 to the host PC, whereas real router-assigned LAN IPs are .2-.254.
    is_virtual_gw = (
        last_octet == 1
        or ip.startswith("192.168.56.")
        or ip.startswith("192.168.137.")
    )
    score = 0 if is_virtual_gw else 100
    if ip.startswith("192.168."):
        score += 30
    elif ip.startswith("10."):
        score += 20
    elif ip.startswith("172."):
        try:
            second = int(parts[1])
            if 16 <= second <= 31:
                score += 10
        except ValueError:
            pass
    return score


def detect_lan_ips() -> list[str]:
    found: list[str] = []
    # Probe common private LAN gateways first so VPN/Clash TUN routes (198.18.0.1) don't shadow Wi-Fi LAN IP
    for target in ("192.168.1.1", "192.168.0.1", "10.0.0.1", "172.16.0.1", "223.5.5.5"):
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
                s.settimeout(0.2)
                s.connect((target, 80))
                ip = s.getsockname()[0]
                if _is_usable_lan_ip(ip) and ip not in found:
                    found.append(ip)
        except OSError:
            pass
    try:
        for ip in socket.gethostbyname_ex(socket.gethostname())[2]:
            if _is_usable_lan_ip(ip) and ip not in found:
                found.append(ip)
    except OSError:
        pass
    found.sort(key=_lan_ip_priority, reverse=True)
    return found


class FastThreadingHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True
    request_queue_size = 64


def make_handler(app_root: Path, saves_dir: Path):
    root_resolved = app_root.resolve()
    saves_resolved = saves_dir.resolve()
    primary_save = saves_resolved / "tsukihime_autosave.thfull"
    backup_save = saves_resolved / "tsukihime_autosave.thfull.bak"
    tmp_save = saves_resolved / "tsukihime_autosave.thfull.tmp"
    bak_tmp_save = saves_resolved / "tsukihime_autosave.thfull.bak.tmp"
    erased_save = saves_resolved / "tsukihime_autosave.thfull.erased.bak"
    save_lock = threading.Lock()
    max_save_bytes = 16 * 1024 * 1024

    gzip_cache: OrderedDict[tuple[str, int, int], bytes] = OrderedDict()
    gzip_lock = threading.Lock()
    raw_cache: OrderedDict[tuple[str, int, int], bytes] = OrderedDict()
    raw_cache_bytes = 0
    raw_lock = threading.Lock()
    path_cache: OrderedDict[str, tuple[Path, str] | None] = OrderedDict()
    path_lock = threading.Lock()

    def resolve_safe_file(raw_path: str) -> tuple[Path, str] | None:
        if "\x00" in raw_path or "\\" in raw_path:
            return None
        with path_lock:
            if raw_path in path_cache:
                val = path_cache[raw_path]
                path_cache.move_to_end(raw_path)
                return val

        norm = posixpath.normpath("/" + raw_path).lstrip("/")
        if not norm or norm == ".":
            norm = "index.html"
        if norm.startswith(".."):
            return None

        candidate = (root_resolved / norm).resolve()
        try:
            rel_posix = candidate.relative_to(root_resolved).as_posix()
        except ValueError:
            return None

        if candidate.is_dir():
            candidate = candidate / "index.html"
            rel_posix = candidate.relative_to(root_resolved).as_posix()

        result: tuple[Path, str] | None
        if candidate.is_file():
            result = (candidate, rel_posix)
        elif "." not in Path(raw_path).name:
            idx_cand = root_resolved / "index.html"
            result = (idx_cand, "index.html") if idx_cand.is_file() else None
        else:
            result = None

        if result is not None:
            with path_lock:
                path_cache[raw_path] = result
                path_cache.move_to_end(raw_path)
                while len(path_cache) > PATH_CACHE_MAX_ENTRIES:
                    path_cache.popitem(last=False)
        return result

    def get_small_raw(file_path: Path, rel_posix: str, file_size: int, mtime_ns: int) -> bytes:
        nonlocal raw_cache_bytes
        key = (rel_posix, file_size, mtime_ns)
        with raw_lock:
            cached = raw_cache.get(key)
            if cached is not None:
                raw_cache.move_to_end(key)
                return cached
        raw = file_path.read_bytes()
        if len(raw) <= RAW_CACHE_MAX_FILE_BYTES:
            with raw_lock:
                if key not in raw_cache:
                    raw_cache[key] = raw
                    raw_cache_bytes += len(raw)
                raw_cache.move_to_end(key)
                while raw_cache_bytes > RAW_CACHE_MAX_TOTAL_BYTES and raw_cache:
                    _, evicted = raw_cache.popitem(last=False)
                    raw_cache_bytes -= len(evicted)
        return raw

    def try_read_valid_save(path: Path) -> bytes | None:
        try:
            if not path.is_file():
                return None
            raw = path.read_bytes()
            if len(raw) < 12:
                return None
            obj = json.loads(raw.decode("utf-8"))
            if isinstance(obj, dict) and "settings" in obj:
                return raw
        except Exception:
            return None
        return None

    def get_gzipped(file_path: Path, rel_posix: str, file_size: int, mtime_ns: int) -> bytes:
        key = (rel_posix, file_size, mtime_ns)
        with gzip_lock:
            cached = gzip_cache.get(key)
            if cached is not None:
                gzip_cache.move_to_end(key)
                return cached
        raw = get_small_raw(file_path, rel_posix, file_size, mtime_ns) if file_size <= RAW_CACHE_MAX_FILE_BYTES else file_path.read_bytes()
        compressed = gzip.compress(raw, compresslevel=5)
        with gzip_lock:
            gzip_cache[key] = compressed
            gzip_cache.move_to_end(key)
            while len(gzip_cache) > GZIP_CACHE_MAX_ENTRIES:
                gzip_cache.popitem(last=False)
        return compressed

    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"
        timeout = 12.0

        def setup(self) -> None:
            super().setup()
            try:
                self.connection.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
                self.connection.setsockopt(socket.SOL_SOCKET, socket.SO_KEEPALIVE, 1)
                self.connection.settimeout(self.timeout)
            except OSError:
                pass

        def handle(self) -> None:
            try:
                super().handle()
            except (socket.timeout, TimeoutError, BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
                pass

        def log_message(self, format: str, *args) -> None:
            return

        def _want_close(self) -> bool:
            req_conn = (self.headers.get("Connection") or "").lower()
            return bool(self.close_connection) or ("close" in req_conn)

        def _send_json_raw(self, status: HTTPStatus, body_bytes: bytes, head_only: bool = False, force_close: bool = False) -> None:
            want_close = force_close or self._want_close()
            if want_close:
                self.close_connection = True
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
            self.send_header("X-Tsuki-Local-Save", "1")
            self.send_header("Content-Length", str(len(body_bytes)))
            self.send_header("Connection", "close" if want_close else "keep-alive")
            if not want_close:
                self.send_header("Keep-Alive", "timeout=12, max=120")
            self.end_headers()
            if not head_only and body_bytes:
                try:
                    self.wfile.write(body_bytes)
                except OSError:
                    self.close_connection = True

        def _is_ping_api_path(self) -> bool:
            return urllib.parse.urlsplit(self.path).path.lower() == "/api/ping"

        def _is_save_api_path(self) -> bool:
            return urllib.parse.urlsplit(self.path).path.lower() == "/api/local-save"

        def do_OPTIONS(self) -> None:
            if not self._is_save_api_path():
                self._send_simple(HTTPStatus.METHOD_NOT_ALLOWED, "Method Not Allowed")
                return
            want_close = self._want_close()
            if want_close:
                self.close_connection = True
            self.send_response(HTTPStatus.NO_CONTENT)
            self.send_header("Allow", "GET, HEAD, POST, DELETE, OPTIONS")
            self.send_header("X-Tsuki-Local-Save", "1")
            self.send_header("Content-Length", "0")
            self.send_header("Connection", "close" if want_close else "keep-alive")
            self.end_headers()

        def do_POST(self) -> None:
            if not self._is_save_api_path():
                self._send_simple(HTTPStatus.METHOD_NOT_ALLOWED, "Method Not Allowed")
                return
            cl_hdr = self.headers.get("Content-Length")
            try:
                content_len = int(cl_hdr) if cl_hdr is not None else -1
            except ValueError:
                content_len = -1
            if content_len <= 0:
                self._send_json_raw(HTTPStatus.BAD_REQUEST, b'{"tsukiLocalSave":1,"ok":false,"error":"missing_body"}', force_close=True)
                return
            if content_len > max_save_bytes:
                self._send_json_raw(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, b'{"tsukiLocalSave":1,"ok":false,"error":"too_large"}', force_close=True)
                return

            buf = bytearray()
            try:
                while len(buf) < content_len:
                    chunk = self.rfile.read(content_len - len(buf))
                    if not chunk:
                        break
                    buf.extend(chunk)
            except OSError:
                self.close_connection = True
                return
            if len(buf) != content_len:
                self._send_json_raw(HTTPStatus.BAD_REQUEST, b'{"tsukiLocalSave":1,"ok":false,"error":"truncated_body"}', force_close=True)
                return

            raw = bytes(buf)
            try:
                obj = json.loads(raw.decode("utf-8"))
                if not isinstance(obj, dict) or "settings" not in obj:
                    raise ValueError("Missing settings object")
            except Exception:
                self._send_json_raw(HTTPStatus.BAD_REQUEST, b'{"tsukiLocalSave":1,"ok":false,"error":"invalid_json"}')
                return

            try:
                with save_lock:
                    saves_resolved.mkdir(parents=True, exist_ok=True)
                    with tmp_save.open("wb") as f:
                        f.write(raw)
                        f.flush()
                        try:
                            os.fsync(f.fileno())
                        except OSError:
                            pass
                    if primary_save.is_file() and primary_save.stat().st_size > 0:
                        try:
                            shutil.copy2(primary_save, bak_tmp_save)
                            os.replace(bak_tmp_save, backup_save)
                        except OSError:
                            pass
                    os.replace(tmp_save, primary_save)
            except OSError:
                self._send_json_raw(HTTPStatus.INTERNAL_SERVER_ERROR, b'{"tsukiLocalSave":1,"ok":false,"error":"io_error"}')
                return

            resp = f'{{"tsukiLocalSave":1,"ok":true,"bytes":{len(raw)}}}'.encode("utf-8")
            self._send_json_raw(HTTPStatus.OK, resp)

        def do_DELETE(self) -> None:
            if not self._is_save_api_path():
                self._send_simple(HTTPStatus.METHOD_NOT_ALLOWED, "Method Not Allowed")
                return
            try:
                with save_lock:
                    if primary_save.is_file():
                        try:
                            shutil.copy2(primary_save, erased_save)
                        except OSError:
                            pass
                        primary_save.unlink()
                    if backup_save.is_file():
                        backup_save.unlink()
            except OSError:
                self._send_json_raw(HTTPStatus.INTERNAL_SERVER_ERROR, b'{"tsukiLocalSave":1,"ok":false,"error":"io_error"}')
                return
            self._send_json_raw(HTTPStatus.OK, b'{"tsukiLocalSave":1,"ok":true,"cleared":true}')

        def do_HEAD(self) -> None:
            if self._is_ping_api_path():
                self._send_json_raw(HTTPStatus.OK, b'{"ok":1,"tsukiLocalServer":1}', head_only=True)
                return
            if self._is_save_api_path():
                self._serve_local_save(head_only=True)
                return
            self._serve(head_only=True)

        def do_GET(self) -> None:
            if self._is_ping_api_path():
                self._send_json_raw(HTTPStatus.OK, b'{"ok":1,"tsukiLocalServer":1}', head_only=False)
                return
            if self._is_save_api_path():
                self._serve_local_save(head_only=False)
                return
            self._serve(head_only=False)

        def _serve_local_save(self, head_only: bool) -> None:
            with save_lock:
                raw = try_read_valid_save(primary_save)
                source = "primary"
                if raw is None:
                    raw = try_read_valid_save(backup_save)
                    source = "backup"
            if raw is not None:
                payload = (
                    f'{{"tsukiLocalSave":1,"exists":true,"source":"{source}","data":'.encode("utf-8")
                    + raw
                    + b"}"
                )
            else:
                payload = b'{"tsukiLocalSave":1,"exists":false}'
            self._send_json_raw(HTTPStatus.OK, payload, head_only=head_only)

        def _send_simple(self, status: HTTPStatus, msg: str) -> None:
            body = msg.encode("utf-8")
            req_conn = (self.headers.get("Connection") or "").lower()
            want_close = bool(self.close_connection) or ("close" in req_conn)
            if want_close:
                self.close_connection = True
            self.send_response(status)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Connection", "close" if want_close else "keep-alive")
            if not want_close:
                self.send_header("Keep-Alive", "timeout=12, max=120")
            self.end_headers()
            if self.command != "HEAD":
                try:
                    self.wfile.write(body)
                except OSError:
                    self.close_connection = True

        def _serve(self, head_only: bool) -> None:
            parsed = urllib.parse.urlsplit(self.path)
            if parsed.path == "/api/fonts":
                directory = root_resolved / "fonts"
                names = []
                try:
                    if not directory.is_symlink():
                        for f in sorted(directory.iterdir()):
                            if (
                                not f.name.lower().endswith((".woff2", ".font.json"))
                                or f.name.startswith(".")
                                or f.is_symlink()
                                or not f.is_file()
                            ):
                                continue
                            if parsed.query == "versions=1":
                                st = f.stat()
                                names.append([f.name, f"{st.st_size:x}-{st.st_mtime_ns:x}"])
                            else:
                                names.append(f.name)
                except OSError:
                    pass  # A font directory is optional.
                self._send_json_raw(HTTPStatus.OK, json.dumps(names).encode(), head_only=head_only)
                return

            raw_path = urllib.parse.unquote(parsed.path)
            resolved = resolve_safe_file(raw_path)
            if resolved is None:
                if ".." in raw_path or "\x00" in raw_path:
                    self._send_simple(HTTPStatus.FORBIDDEN, "Forbidden")
                else:
                    self._send_simple(HTTPStatus.NOT_FOUND, "Not Found")
                return
            candidate, rel_posix = resolved

            try:
                st = candidate.stat()
            except OSError:
                with path_lock:
                    path_cache.pop(raw_path, None)
                self._send_simple(HTTPStatus.NOT_FOUND, "Not Found")
                return

            ext = candidate.suffix.lower()
            ctype = EXTRA_MIMES.get(ext) or mimetypes.guess_type(candidate.name)[0] or "application/octet-stream"
            file_size = st.st_size
            range_hdr = self.headers.get("Range")
            accept_enc = (self.headers.get("Accept-Encoding") or "").lower()
            use_gzip = (
                ext in COMPRESSIBLE_EXTS
                and file_size >= GZIP_MIN_BYTES
                and not range_hdr
                and "gzip" in accept_enc
            )
            etag = f'W/"{file_size:x}-{st.st_mtime_ns:x}{"-gz" if use_gzip else ""}"'

            is_immutable = (
                rel_posix != "index.html"
                and rel_posix != "manifest.json"
                and not rel_posix.startswith(("remake-config/", "fonts/"))
                and (ext in IMMUTABLE_EXTS or rel_posix.startswith(IMMUTABLE_PREFIXES))
            )
            cache_ctrl = "public, max-age=31536000, immutable" if is_immutable else "no-cache"

            if (
                re.fullmatch(r"fonts/[^/]+/[0-9a-f]{24}\.woff2", rel_posix)
                or (
                    rel_posix.startswith("fonts/")
                    and ext == ".woff2"
                    and parsed.query == f"v={file_size:x}-{st.st_mtime_ns:x}"
                )
            ):
                cache_ctrl = "private, max-age=31536000, immutable"

            req_conn = (self.headers.get("Connection") or "").lower()
            want_close = bool(self.close_connection) or ("close" in req_conn)
            conn_hdr = "close" if want_close else "keep-alive"
            if want_close:
                self.close_connection = True

            # Fast 304 Not Modified on ETag hit (zero disk read; RFC 9110: omit Content-Length on 304)
            inm = self.headers.get("If-None-Match")
            if inm and not range_hdr and etag in inm:
                self.send_response(HTTPStatus.NOT_MODIFIED)
                self.send_header("ETag", etag)
                self.send_header("Cache-Control", cache_ctrl)
                if ext in COMPRESSIBLE_EXTS:
                    self.send_header("Vary", "Accept-Encoding")
                self.send_header("Connection", conn_hdr)
                if not want_close:
                    self.send_header("Keep-Alive", "timeout=12, max=120")
                self.end_headers()
                return

            if use_gzip:
                gz_body = get_gzipped(candidate, rel_posix, file_size, st.st_mtime_ns)
                self.send_response(HTTPStatus.OK)
                self.send_header("Content-Type", ctype)
                self.send_header("Content-Encoding", "gzip")
                self.send_header("Vary", "Accept-Encoding")
                self.send_header("ETag", etag)
                self.send_header("Cache-Control", cache_ctrl)
                self.send_header("Content-Length", str(len(gz_body)))
                self.send_header("Connection", conn_hdr)
                if not want_close:
                    self.send_header("Keep-Alive", "timeout=12, max=120")
                self.end_headers()
                if not head_only:
                    try:
                        self.wfile.write(gz_body)
                    except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
                        self.close_connection = True
                return

            start = 0
            end = file_size - 1 if file_size > 0 else 0
            status = HTTPStatus.OK

            if range_hdr and file_size > 0:
                m = re.match(r"^bytes=(\d*)-(\d*)$", range_hdr.strip())
                if m:
                    s_str, e_str = m.group(1), m.group(2)
                    if not s_str and e_str:
                        suffix = int(e_str)
                        start = max(0, file_size - suffix)
                        end = file_size - 1
                        status = HTTPStatus.PARTIAL_CONTENT
                    elif s_str:
                        start = int(s_str)
                        end = min(int(e_str), file_size - 1) if e_str else file_size - 1
                        if 0 <= start <= end < file_size:
                            status = HTTPStatus.PARTIAL_CONTENT
                        else:
                            self.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                            self.send_header("Content-Range", f"bytes */{file_size}")
                            self.send_header("Content-Length", "0")
                            self.send_header("Connection", conn_hdr)
                            self.end_headers()
                            return

            send_len = 0 if file_size == 0 else (end - start + 1)
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("ETag", etag)
            self.send_header("Cache-Control", cache_ctrl)
            if ext in COMPRESSIBLE_EXTS:
                self.send_header("Vary", "Accept-Encoding")
            self.send_header("Content-Length", str(send_len))
            if status == HTTPStatus.PARTIAL_CONTENT:
                self.send_header("Content-Range", f"bytes {start}-{end}/{file_size}")
            self.send_header("Connection", conn_hdr)
            if not want_close:
                self.send_header("Keep-Alive", "timeout=12, max=120")
            self.end_headers()

            if head_only or send_len == 0:
                return

            if not range_hdr and file_size <= RAW_CACHE_MAX_FILE_BYTES:
                raw_body = get_small_raw(candidate, rel_posix, file_size, st.st_mtime_ns)
                try:
                    self.wfile.write(raw_body)
                except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
                    self.close_connection = True
                return

            with candidate.open("rb") as f:
                if start > 0:
                    f.seek(start)
                remaining = send_len
                while remaining > 0:
                    chunk = f.read(min(CHUNK_SIZE, remaining))
                    if not chunk:
                        self.close_connection = True
                        break
                    try:
                        self.wfile.write(chunk)
                    except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
                        self.close_connection = True
                        break
                    remaining -= len(chunk)

    return Handler


def main() -> None:
    parser = argparse.ArgumentParser(description="Tsukihime Remaster All-Ages Local Server")
    parser.add_argument("--app-dir", default=str(Path(__file__).resolve().parent.parent / "app"))
    parser.add_argument("--saves-dir", default="", help="Directory for automatic on-disk saves (default: <game-root>/saves)")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=18888)
    parser.add_argument("--lan", action="store_true", help="Listen on 0.0.0.0 for LAN Wi-Fi phone/tablet play")
    parser.add_argument("--no-open", action="store_true")
    args = parser.parse_args()

    app_dir = Path(args.app_dir).resolve()
    if not (app_dir / "index.html").is_file():
        print(f"[错误] 找不到 {app_dir / 'index.html'}，请先将整个压缩包完整解压到文件夹后再运行！", file=sys.stderr)
        sys.exit(1)
    if not (app_dir / "static" / "logic.txt").is_file():
        print("[错误] 缺少核心剧本文件 app/static/logic.txt！", file=sys.stderr)
        print("  您可能只下载了约 1.4 MB 的增量补丁包 (Patch.zip)，尚未下载 1.3 GB 完整整合包 (Portable.zip)。", file=sys.stderr)
        print("  请先下载并完整解压 Portable.zip，再将补丁覆盖解压到完整包根目录！", file=sys.stderr)
        sys.exit(1)
    if not (app_dir / "remake-assets" / "remake_index.json").is_file() or not (app_dir / "remake-voice" / "voice_manifest.json").is_file():
        print("[警告] 检测到离线图片或语音目录不完整 (app/remake-assets 或 app/remake-voice 缺失)！", file=sys.stderr)
        print("  若游玩时无图无语音，请确认下载并完整解压了 1.3 GB 的 Portable.zip（非 GitHub 源码 ZIP 或解压中断）。", file=sys.stderr)

    saves_dir = Path(args.saves_dir).resolve() if args.saves_dir else (app_dir.parent / "saves").resolve()
    bind_host = "0.0.0.0" if args.lan else args.host
    url = f"http://127.0.0.1:{args.port}/"
    port_open, is_own = probe_port(bind_host, args.port)
    if port_open:
        if not is_own:
            print(f"[错误] 端口 {args.port} 已被本机其他程序占用（非月姬本地服务）。请先关闭占用程序或改用 --port 18889。", file=sys.stderr)
            sys.exit(1)
        if args.lan:
            print(f"[月姬 · 重制版] 检测到端口 {args.port} 已被本机普通单机服务占用。请先关闭旧的终端窗口后再开启 --lan 局域网模式。")
            return
        print(f"[月姬 · 重制版] 检测到本地服务已在 {url} 运行，直接打开页面...")
        if not args.no_open and not is_ios_ashell_env():
            webbrowser.open(url)
        return

    wakelock_acquired = acquire_termux_wakelock()
    server = FastThreadingHTTPServer((bind_host, args.port), make_handler(app_dir, saves_dir))
    print("==========================================================")
    print("  月姬 · 重制版 (全年龄离线版 v1.9.9 · 自动存档 + 内存热缓存 + Gzip) 已启动")
    print(f"  本机访问地址: {url}")
    if bind_host == "0.0.0.0":
        lan_ips = detect_lan_ips()
        if lan_ips:
            print(f"  手机/平板局域网地址: http://{lan_ips[0]}:{args.port}/")
            for idx, extra_ip in enumerate(lan_ips[1:3], 1):
                print(f"  备用局域网地址 #{idx}: http://{extra_ip}:{args.port}/")
        else:
            print(f"  局域网模式已开启: 请用本机局域网 IP + :{args.port}/ 访问")
    print(f"  本地自动存档: {saves_dir / 'tsukihime_autosave.thfull'} (跨浏览器/换IP/手机重开自动恢复)")
    if is_ios_ashell_env():
        print("  [iOS a-Shell 必看防无图无语音提示]")
        print("    iOS 切后台约 10-30 秒后会冻结 a-Shell，导致文字能点但后续图片和语音全部拉不到！")
        print("    * iPad 用户：请务必用「分屏 (Split View) / 侧拉」把 a-Shell 和 Safari 同时留在前台。")
        print("    * iPhone 用户：单屏无法常驻后台，强烈建议改用电脑双击「手机局域网游玩.bat」连同一 Wi-Fi 游玩！")
    elif is_termux_env():
        print(f"  [Android Termux] Wakelock 唤醒锁: {'已自动开启' if wakelock_acquired else '未自动获取(请在下拉通知栏点 Acquire wakelock)'}")
        print("  [荣耀/华为/小米防冻结必看] 请在系统「设置 -> 应用启动管理/电池」将 Termux 设为")
        print("    「手动管理: 允许后台活动 + 允许自启动」，否则切到浏览器 1 分钟后系统会冻结服务导致卡死!")
        print("    也可直接用平板「分屏/悬浮小窗」把 Termux 缩在角落，彻底防止国产系统杀后台。")
        if is_android_slow_fuse(app_dir):
            print("  [速度警告] 当前解压在 /sdcard 共享存储 (Android FUSE 读写极慢)!")
            print("    强烈建议拷贝到 Termux 内部目录以获得 20 倍加速，例如:")
            print(f"      cp -r \"{app_dir.parent}\" ~/tsukihime && cd ~/tsukihime && bash android_termux_start.sh")
    else:
        print("  移动端提示: iPhone 推荐用电脑 --lan 局域网直连；iPad 可用 a-Shell 分屏；Android 请用 Termux 运行 android_termux_start.sh")
    print("  游玩期间请保持此终端开启，按 Ctrl+C 停止本地服务。")
    print("==========================================================", flush=True)
    if not args.no_open and not args.lan and not is_ios_ashell_env():
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止本地服务。")
    finally:
        server.server_close()
        if wakelock_acquired:
            release_termux_wakelock()


if __name__ == "__main__":
    main()
