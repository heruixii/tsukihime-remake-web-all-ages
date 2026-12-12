#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

if command -v termux-wake-lock >/dev/null 2>&1; then
  termux-wake-lock || true
fi

PY_BIN=""
if command -v python3 >/dev/null 2>&1; then
  PY_BIN="python3"
elif command -v python >/dev/null 2>&1; then
  PY_BIN="python"
else
  echo "[错误] 未检测到 Python，请先在 Termux 中执行: pkg install python"
  exit 1
fi

case "$SCRIPT_DIR" in
  /sdcard/*|/storage/emulated/*|*/storage/shared/*)
    echo "=========================================================="
    echo "[速度提示] 当前位于 Android 共享存储 (/sdcard)，FUSE 读写会明显变慢！"
    echo "建议复制到 Termux 内部目录以获得 20 倍加载速度："
    echo "  cp -r \"$SCRIPT_DIR\" ~/tsukihime && cd ~/tsukihime && bash android_termux_start.sh"
    echo "=========================================================="
    ;;
esac

echo "[提示] 启动后请用 Chrome / Edge / 系统浏览器打开: http://127.0.0.1:18888/"
echo "[荣耀/华为/小米平板防卡死] 请务必在系统「电池/应用启动管理」允许 Termux 后台活动，或在通知栏点 Acquire wakelock！"
exec "$PY_BIN" "$SCRIPT_DIR/server/local_server.py" --app-dir "$SCRIPT_DIR/app" --port 18888 --no-open
