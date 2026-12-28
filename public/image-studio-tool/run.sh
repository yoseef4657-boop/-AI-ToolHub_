#!/usr/bin/env bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

PY_BIN=""
if command -v python3 >/dev/null 2>&1; then
  PY_BIN="python3"
elif command -v python >/dev/null 2>&1; then
  PY_BIN="python"
else
  echo "Python غير مثبت. ثبّته أولاً ثم أعد المحاولة:"
  echo "  pkg install -y python"
  exit 1
fi

if [ ! -f ".env" ] && [ -f ".env.example" ]; then
  cp .env.example .env
  chmod 600 .env 2>/dev/null || true
fi

CURRENT_KEY=""
if [ -f ".env" ]; then
  CURRENT_KEY="$(grep -E '^GEMINI_API_KEY=' .env | head -n1 | cut -d'=' -f2- | tr -d '[:space:]"'"'")"
fi

if [ -z "$CURRENT_KEY" ] && [ -z "${GEMINI_API_KEY:-}" ]; then
  echo ""
  echo "=== Add Cat AI — إعداد مفتاح GEMINI_API_KEY لمرة واحدة ==="
  read -r -s -p "الصق مفتاح GEMINI_API_KEY (لن يظهر أثناء الكتابة) ثم اضغط Enter: " USER_KEY </dev/tty || USER_KEY=""
  echo ""
  USER_KEY="$(printf '%s' "$USER_KEY" | tr -d '[:space:]')"
  if [ -n "$USER_KEY" ]; then
    if [ -f ".env" ]; then
      grep -v -E '^GEMINI_API_KEY=' .env > .env.tmp || true
      mv .env.tmp .env
    fi
    printf 'GEMINI_API_KEY=%s\n' "$USER_KEY" >> .env
    chmod 600 .env 2>/dev/null || true
    echo "تم حفظ المفتاح محلياً بأمان في .env"
  else
    echo "تنبيه: لم يتم إدخال مفتاح. سيعمل المحرّر اليدوي فقط حتى تضيف GEMINI_API_KEY في ملف .env"
  fi
fi

echo ""
echo "جارٍ تشغيل Add Cat AI — استوديو الصور..."
echo "افتح الرابط التالي في المتصفح: http://127.0.0.1:8002"
echo "لإيقاف الخادم اضغط: Ctrl + C"
echo ""

exec "$PY_BIN" server.py
