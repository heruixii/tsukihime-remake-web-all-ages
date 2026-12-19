@echo off
setlocal
title Tsukihime Remaster (All-Ages Offline)
set "BASE=%~dp0"
if "%BASE:~-1%"=="\" set "BASE=%BASE:~0,-1%"

echo [Tsukihime Remaster] Starting local server on http://127.0.0.1:18888/ ...
echo.

if not exist "%BASE%\app\index.html" (
  echo [ERROR] Cannot find "%BASE%\app\index.html".
  echo Please extract the ENTIRE ZIP archive into a folder first ^(do NOT run inside WinRAR/7-Zip^).
  echo.
  pause
  exit /b 1
)
if not exist "%BASE%\app\static\logic.txt" (
  echo [ERROR] Missing game script "%BASE%\app\static\logic.txt"!
  echo You may have downloaded ONLY the ~1.4 MB Patch ZIP instead of the 1.3 GB Portable ZIP.
  echo Please download and extract Tsukihime-Remaster-AllAges-*-Portable.zip first, then apply patches on top.
  echo.
  pause
  exit /b 1
)

set "PS_EXE=powershell"
if exist "%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" (
  set "PS_EXE=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
)

"%PS_EXE%" -NoProfile -ExecutionPolicy Bypass -File "%BASE%\server\local_server.ps1" -AppDir "%BASE%\app" -Port 18888
if not errorlevel 1 exit /b 0

echo.
echo [WARN] PowerShell launcher exited with error %errorlevel%. Trying Python 3 fallback...
where python >nul 2>&1
if not errorlevel 1 (
  python "%BASE%\server\local_server.py" --app-dir "%BASE%\app" --port 18888
  if not errorlevel 1 exit /b 0
)
where py >nul 2>&1
if not errorlevel 1 (
  py -3 "%BASE%\server\local_server.py" --app-dir "%BASE%\app" --port 18888
  if not errorlevel 1 exit /b 0
)

echo.
echo [ERROR] Failed to start local server.
echo Windows 7 tip: make sure .NET Framework / PowerShell is enabled, or install Python 3,
echo and open http://127.0.0.1:18888/ using Chrome 109 / Edge 109 / Firefox 115 ESR / Supermium.
echo.
pause
exit /b 1
