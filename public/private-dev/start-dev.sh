#!/usr/bin/env bash
set -e
cd "$(dirname "${BASH_SOURCE[0]}")"
PORT="${DEV_PORT:-8001}"
echo "Add Cat AI Developer Server -> http://127.0.0.1:${PORT}/admin.html"
exec python3 -m http.server "${PORT}"
