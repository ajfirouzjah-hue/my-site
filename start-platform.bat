@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
title Nasab Bandpey - Local Platform Server

echo ============================================================
echo   NASAB BANDPEY - Local all-in-one platform (test server)
echo ============================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js 22+ is required. Install it from https://nodejs.org and run this file again.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [1/3] Installing dependencies ^(first run only^)...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo [ERROR] npm install failed. Check your internet connection and try again.
    pause
    exit /b 1
  )
)

if not exist "dist\index.html" (
  echo [2/3] Building the web app ^(first run only^)...
  call npm run build
  if errorlevel 1 (
    echo [ERROR] Build failed.
    pause
    exit /b 1
  )
)

echo [3/3] Starting server on http://localhost:8787 ...
echo.
echo.
echo   Demo login  : open http://localhost:8787/#/login and click a demo role (no password)
echo   Passwords   : stored only locally in platform\data\local-secrets.json (not in git)
echo.
echo   Keep this window open while you use the platform. Press Ctrl+C to stop.
echo.
set "OPEN_FLAG=--open"
if "%NASAB_NO_OPEN%"=="1" set "OPEN_FLAG="
node --disable-warning=ExperimentalWarning platform\server\server.mjs %OPEN_FLAG%
if errorlevel 1 (
  echo.
  echo [ERROR] Server stopped unexpectedly. See the message above.
  pause
)
endlocal
