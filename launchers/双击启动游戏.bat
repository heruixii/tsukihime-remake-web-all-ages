@echo off
chcp 65001 >nul
setlocal
set "BASE=%~dp0"
if "%BASE:~-1%"=="\" set "BASE=%BASE:~0,-1%"
powershell -NoProfile -ExecutionPolicy Bypass -File "%BASE%\server\local_server.ps1" -AppDir "%BASE%\app" -Port 18888
if errorlevel 1 (
  echo.
  echo 启动遇到异常，请确认已完整解压压缩包（不要在压缩软件内直接双击运行）。
  pause
)
