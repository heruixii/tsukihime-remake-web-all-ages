#!/usr/bin/env python3
"""Zero-dependency Python 3 local HTTP server for Tsukihime Remaster All-Ages Offline Edition.

Binds fixed port 127.0.0.1:18888 so browser localStorage saves persist across restarts,
supports HTTP Range requests (206 Partial Content) for smooth audio seeking, and provides
SPA history fallback for client routes.
"""

from __future__ import annotations

import argparse
import mimetypes
import os
import re
import socket
import sys
import urllib.parse
import webbrowser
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
    ".svg": "image/svg+xml",
    ".woff2": "font/woff2",
    ".ogg": "audio/ogg",
    ".webm": "audio/webm",
    ".m4a": "audio/mp4",
    ".wasm": "application/wasm",
}


def port_in_use(host: str, port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(0.25)
        return s.connect_ex((host, port)) == 0


def make_handler(app_root: Path):
    root_resolved = app_root.resolve()

    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, format: str, *args) -> None:
            return

        def do_HEAD(self) -> None:
            self._serve(head_only=True)

        def do_GET(self) -> None:
            self._serve(head_only=False)

        def _serve(self, head_only: bool) -> None:
            parsed = urllib.parse.urlsplit(self.path)
            raw_path = urllib.parse.unquote(parsed.path)
            rel = raw_path.lstrip("/")
            if not rel:
                rel = "index.html"
            candidate = (root_resolved / rel).resolve()
            try:
                candidate.relative_to(root_resolved)
            except ValueError:
                self.send_error(HTTPStatus.FORBIDDEN, "Forbidden")
                return

            if candidate.is_dir():
                candidate = candidate / "index.html"

            if not candidate.is_file():
                # SPA fallback only for extension-less client routes
                if "." not in Path(raw_path).name:
                    candidate = root_resolved / "index.html"
                else:
                    self.send_error(HTTPStatus.NOT_FOUND, "Not Found")
                    return

            ext = candidate.suffix.lower()
            ctype = EXTRA_MIMES.get(ext) or mimetypes.guess_type(candidate.name)[0] or "application/octet-stream"
            file_size = candidate.stat().st_size

            start = 0
            end = file_size - 1 if file_size > 0 else 0
            status = HTTPStatus.OK

            range_hdr = self.headers.get("Range")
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
                            self.send_header("Connection", "close")
                            self.end_headers()
                            return

            send_len = 0 if file_size == 0 else (end - start + 1)
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(send_len))
            if status == HTTPStatus.PARTIAL_CONTENT:
                self.send_header("Content-Range", f"bytes {start}-{end}/{file_size}")
            self.send_header("Connection", "close")
            self.end_headers()

            if head_only or send_len == 0:
                return

            with candidate.open("rb") as f:
                if start > 0:
                    f.seek(start)
                remaining = send_len
                while remaining > 0:
                    chunk = f.read(min(65536, remaining))
                    if not chunk:
                        break
                    try:
                        self.wfile.write(chunk)
                    except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                        break
                    remaining -= len(chunk)

    return Handler


def main() -> None:
    parser = argparse.ArgumentParser(description="Tsukihime Remaster All-Ages Local Server")
    parser.add_argument("--app-dir", default=str(Path(__file__).resolve().parent.parent / "app"))
    parser.add_argument("--port", type=int, default=18888)
    parser.add_argument("--no-open", action="store_true")
    args = parser.parse_args()

    app_dir = Path(args.app_dir).resolve()
    if not (app_dir / "index.html").is_file():
        print(f"[ERROR] Missing index.html in {app_dir}", file=sys.stderr)
        sys.exit(1)

    url = f"http://127.0.0.1:{args.port}/"
    if port_in_use("127.0.0.1", args.port):
        print(f"[月姬 · 重制版] 检测到本地服务已在 {url} 运行，直接打开页面...")
        if not args.no_open:
            webbrowser.open(url)
        return

    server = ThreadingHTTPServer(("127.0.0.1", args.port), make_handler(app_dir))
    print("==========================================================")
    print("  月姬 · 重制版 (全年龄本地离线版) 已启动")
    print(f"  本地访问地址: {url}")
    print("  固定端口说明: 请始终通过本脚本启动，以保留浏览器本地存档")
    print("  游玩期间请保持此终端开启，按 Ctrl+C 停止本地服务。")
    print("==========================================================")
    if not args.no_open:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止本地服务。")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
