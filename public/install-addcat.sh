#!/usr/bin/env bash
set -e

BASE_URL="${ADDCAT_URL:-https://ais-dev-siizzxu2dmpeq3ozpwvhpc-627605691953.europe-west1.run.app}"
DIR="${HOME}/addcat-suite"

echo "=== Add كات اي اي — تثبيت الحزمة الكاملة (User 8000 + Dev 8001) ==="

if command -v pkg >/dev/null 2>&1; then
  pkg update -y >/dev/null 2>&1 || true
  pkg install -y python git unzip curl
fi

mkdir -p "$DIR"
cd "$DIR"

echo "جارٍ تحميل الحزمة الكاملة..."
curl -fL -o add-cat-full-suite.zip "${BASE_URL}/add-cat-full-suite.zip"
unzip -o add-cat-full-suite.zip >/dev/null
rm -f add-cat-full-suite.zip
chmod +x run.sh update.sh

exec bash ./run.sh both
