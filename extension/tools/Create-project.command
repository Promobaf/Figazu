#!/bin/bash
# Creates a new local project. Signing and notarization happen in Xcode.
set -euo pipefail
cd "$(dirname "$0")"
resources="$PWD/Figazu-Safari"
if [[ ! -f "$resources/manifest.json" ]]; then
  echo "Распакуйте комплект целиком. Рядом со скриптом нужна папка Figazu-Safari." >&2
  exit 1
fi

packager=safari-web-extension-packager
if ! xcrun --find "$packager" >/dev/null 2>&1; then
  packager=safari-web-extension-converter
  if ! xcrun --find "$packager" >/dev/null 2>&1; then
    echo "Установите и откройте Xcode. Выберите его в Xcode → Settings → Locations → Command Line Tools." >&2
    exit 1
  fi
fi

identifier=${1:-}
if [[ -z "$identifier" ]]; then
  echo "Для обновления используйте прежний Bundle ID приложения."
  read -r -p "Bundle ID вашей организации для Figazu (например, com.company.figazu): " identifier
fi
if [[ ! "$identifier" =~ ^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+$ ]]; then
  echo "Проверьте Bundle ID. Нужны латинские буквы, цифры или дефисы в частях, разделённых точкой." >&2
  exit 1
fi

workspace=$(mktemp -d "$PWD/Xcode.XXXXXX")
echo "Проект будет создан в $workspace"
xcrun "$packager" "$resources" --project-location "$workspace" \
  --app-name Figazu --bundle-identifier "$identifier" --swift \
  --macos-only --copy-resources --no-prompt
echo "Выберите свою команду в Signing & Capabilities у приложения и расширения. Дальнейшие шаги описаны в Release.html."
