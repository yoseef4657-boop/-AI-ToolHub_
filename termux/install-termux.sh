#!/usr/bin/env bash
set -e

echo "=== Add كات اي اي — تثبيت أداة Termux ==="

if command -v pkg >/dev/null 2>&1; then
  pkg update -y
  pkg install -y nodejs-lts git
fi

if [ ! -f package.json ]; then
  echo "شغّل هذا السكربت من داخل مجلد المشروع (Add-)."
  exit 1
fi

npm install

if [ ! -f .env ] && [ -f .env.example ]; then
  cp .env.example .env
  echo ""
  echo "تم إنشاء ملف .env — افتحه وضع قيمة GEMINI_API_KEY الخاصة بك:"
  echo "  nano .env"
fi

PROJECT_DIR="$(pwd)"
SHELL_RC="$HOME/.bashrc"
ALIAS_LINE="alias addcat='cd \"$PROJECT_DIR\" && node termux/addcat.mjs'"

if [ -f "$SHELL_RC" ] && grep -q "alias addcat=" "$SHELL_RC"; then
  sed -i "s|alias addcat=.*|$ALIAS_LINE|" "$SHELL_RC"
else
  echo "$ALIAS_LINE" >> "$SHELL_RC"
fi

echo ""
echo "✓ اكتمل التثبيت بنجاح!"
echo "شغّل الأداة الآن بالأمر:"
echo "  npm run termux"
echo "أو بعد إعادة فتح Termux اكتب فقط:"
echo "  addcat"
