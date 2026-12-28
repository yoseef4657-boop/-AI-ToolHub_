#!/usr/bin/env bash
set -e
cd "$(dirname "${BASH_SOURCE[0]}")"

PY_BIN="python3"
command -v python3 >/dev/null 2>&1 || PY_BIN="python"

if [ ! -f ".env" ] && [ -f ".env.example" ]; then
  cp .env.example .env
  chmod 600 .env 2>/dev/null || true
fi

CUR_KEY="$(grep -E '^GEMINI_API_KEY=' .env | head -n1 | cut -d'=' -f2- | tr -d '[:space:]"'"'")"
if [ -z "$CUR_KEY" ] && [ -z "${GEMINI_API_KEY:-}" ]; then
  echo ""
  echo "=== Add كات اي اي — إعداد مفتاح GEMINI_API_KEY ==="
  read -r -s -p "الصق مفتاح GEMINI_API_KEY (مخفي أثناء الكتابة): " K </dev/tty || K=""
  echo ""
  K="$(printf '%s' "$K" | tr -d '[:space:]')"
  if [ -n "$K" ]; then
    grep -v -E '^GEMINI_API_KEY=' .env > .env.tmp || true
    mv .env.tmp .env
    printf 'GEMINI_API_KEY=%s\n' "$K" >> .env
    chmod 600 .env 2>/dev/null || true
  fi
fi

echo ""
echo "جارٍ تشغيل خادمي Add كات اي اي..."
echo "  المستخدمين: http://127.0.0.1:8000"
echo "  المطورين:   http://127.0.0.1:8001/admin.html"
echo ""
exec "$PY_BIN" server.py --mode "${1:-both}"
