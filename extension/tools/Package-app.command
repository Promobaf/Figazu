#!/bin/bash
# Run after Xcode Direct Distribution and export of the notarized app.
set -euo pipefail
if [[ $# != 1 || ! -d "$1/Contents/PlugIns" ]]; then
  echo 'Укажите путь к экспортированному приложению. Пример: bash Package-app.command "/путь/к/Figazu.app"' >&2
  exit 1
fi
app=$(cd "$1" && pwd -P)
cd "$(dirname "$0")"
plugins=("$app"/Contents/PlugIns/*.appex)
if [[ "${#plugins[@]}" != 1 || ! -f "${plugins[0]}/Contents/Resources/manifest.json" ]]; then
  echo "В приложении не найдено единственное расширение Safari с manifest.json." >&2
  exit 1
fi
resources="${plugins[0]}/Contents/Resources"
version=$(plutil -extract version raw -o - Figazu-Safari/manifest.json)
if [[ "$version" != "$(plutil -extract version raw -o - "$resources/manifest.json")" ]]; then
  echo "Версия расширения не совпадает с версией комплекта Figazu." >&2
  exit 1
fi
for asset in Figazu-Safari/*.js Figazu-Safari/*.css Figazu-Safari/popup.html Figazu-Safari/vendor/figma.js; do
  cmp "$asset" "$resources/${asset#Figazu-Safari/}"
done
codesign --verify --deep --strict --verbose=2 "$app"
for component in "$app" "${plugins[0]}"; do
  signature=$(codesign --display --verbose=4 "$component" 2>&1)
  if ! grep -q '^Authority=Developer ID Application:' <<< "$signature"; then
    echo "Нужна подпись Developer ID Application для $component." >&2
    exit 1
  fi
done
xcrun stapler validate "$app"
spctl --assess --type execute --verbose=2 "$app"
out=$(mktemp -d "$PWD/Release.XXXXXX")
ditto -c -k --keepParent "$app" "$out/Figazu-Mac.zip"
echo "Архив для установки Figazu $version готов в $out/Figazu-Mac.zip"
