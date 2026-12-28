#!/usr/bin/env bash
set -e
cd "$(dirname "${BASH_SOURCE[0]}")"
PORT="${USER_PORT:-8000}"
mkdir -p ./public_user
cp -f ./index.html ./public_user/index.html
echo "Add Cat AI User Server -> http://127.0.0.1:${PORT}"
exec python3 -m http.server "${PORT}" --directory ./public_user
