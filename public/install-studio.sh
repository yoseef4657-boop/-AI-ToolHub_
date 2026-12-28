#!/usr/bin/env bash
set -e

BASE_URL="${ADDCAT_URL:-https://ais-dev-siizzxu2dmpeq3ozpwvhpc-627605691953.europe-west1.run.app}"
TARGET_DIR="${HOME}/addcat-studio"

echo "=== Add كات اي اي — مثبّت استوديو الصور ==="

if command -v pkg >/dev/null 2>&1; then
  pkg update -y >/dev/null 2>&1 || true
  pkg install -y python unzip curl
fi

mkdir -p "$TARGET_DIR"
cd "$TARGET_DIR"

echo "جارٍ تحميل الحزمة..."
curl -fL -o add-cat-image-studio.zip "${BASE_URL}/add-cat-image-studio.zip"
unzip -o add-cat-image-studio.zip >/dev/null
rm -f add-cat-image-studio.zip
chmod +x run.sh

exec bash ./run.sh
