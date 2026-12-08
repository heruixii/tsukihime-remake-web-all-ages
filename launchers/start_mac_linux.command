#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
if ! command -v python3 >/dev/null 2>&1; then
  echo "[错误] 未找到 python3，请先安装 Python 3 后再运行。"
  exit 1
fi
exec python3 "$SCRIPT_DIR/server/local_server.py" --app-dir "$SCRIPT_DIR/app" --port 18888
