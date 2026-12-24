#!/usr/bin/env bash
# One-click local launcher for macOS / Linux (requires Node.js 22+)
set -e
cd "$(dirname "$0")"
if [ ! -d node_modules ]; then npm install --no-audit --no-fund; fi
if [ ! -f dist/index.html ]; then npm run build; fi
echo "Starting Nasab Bandpey on http://localhost:8787 ..."
if [ "$NASAB_NO_OPEN" = "1" ]; then
  node --disable-warning=ExperimentalWarning platform/server/server.mjs
else
  node --disable-warning=ExperimentalWarning platform/server/server.mjs --open
fi
