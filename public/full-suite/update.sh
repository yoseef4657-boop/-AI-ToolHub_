#!/usr/bin/env bash
set -e
cd "$(dirname "${BASH_SOURCE[0]}")"

UPSTREAM="$(grep -E '^ADDCAT_UPSTREAM_URL=' .env 2>/dev/null | head -n1 | cut -d'=' -f2- | tr -d '[:space:]')"
UPSTREAM="${UPSTREAM:-https://ais-dev-siizzxu2dmpeq3ozpwvhpc-627605691953.europe-west1.run.app}"

echo "جارٍ فحص وتحديث الملفات من: $UPSTREAM"
mkdir -p .update_tmp
curl -fL -o .update_tmp/suite.zip "${UPSTREAM}/add-cat-full-suite.zip"
unzip -o .update_tmp/suite.zip -d .update_tmp/unpacked >/dev/null

# Preserve user .env and dev_data/ memory + versions
cp -f .update_tmp/unpacked/server.py ./server.py
cp -f .update_tmp/unpacked/version.json ./version.json
cp -f .update_tmp/unpacked/run.sh ./run.sh
cp -f .update_tmp/unpacked/update.sh ./update.sh
cp -f .update_tmp/unpacked/dev/admin.html ./dev/admin.html
chmod +x ./run.sh ./update.sh

rm -rf .update_tmp
echo "تم التحديث بنجاح مع الحفاظ على ملف .env وذاكرة المطورين وسجل الإصدارات."
