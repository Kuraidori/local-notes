#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
PORT="${PORT:-3847}"
URL="http://127.0.0.1:${PORT}"

echo "Starting Local Notes on ${URL}..."
(sleep 1 && open "${URL}" 2>/dev/null || true) &
exec python3 server.py --port "${PORT}"
