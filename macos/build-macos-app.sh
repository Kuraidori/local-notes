#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
MACOS_DIR="${ROOT_DIR}/macos"
BUILD_TMP="$(mktemp -d /tmp/localnotes-build.XXXXXX)"
MOD_CACHE="${BUILD_TMP}/module-cache"
mkdir -p "${MOD_CACHE}"
export TMPDIR="${BUILD_TMP}"
export CLANG_MODULE_CACHE_PATH="${MOD_CACHE}"
APP_BUNDLE="${ROOT_DIR}/Local Notes.app"
DMG_PATH="${ROOT_DIR}/Local Notes.dmg"

cleanup() {
  rm -rf "${BUILD_TMP}"
}
trap cleanup EXIT

echo "1/5 Generating custom macOS app icon..."
swiftc -module-cache-path "${MOD_CACHE}" -framework AppKit "${MACOS_DIR}/make_icon.swift" -o "${BUILD_TMP}/make_icon"
"${BUILD_TMP}/make_icon" "${BUILD_TMP}/AppIcon.icns"

echo "2/5 Compiling native Swift Cocoa + WKWebView launcher..."
swiftc -O \
  -module-cache-path "${MOD_CACHE}" \
  -framework AppKit \
  -framework WebKit \
  "${MACOS_DIR}/LocalNotesApp.swift" \
  -o "${BUILD_TMP}/LocalNotes"

echo "3/5 Assembling Local Notes.app bundle..."
rm -rf "${APP_BUNDLE}"
mkdir -p "${APP_BUNDLE}/Contents/MacOS"
mkdir -p "${APP_BUNDLE}/Contents/Resources/app"

cp "${BUILD_TMP}/LocalNotes" "${APP_BUNDLE}/Contents/MacOS/LocalNotes"
chmod +x "${APP_BUNDLE}/Contents/MacOS/LocalNotes"
cp "${MACOS_DIR}/Info.plist" "${APP_BUNDLE}/Contents/Info.plist"
cp "${BUILD_TMP}/AppIcon.icns" "${APP_BUNDLE}/Contents/Resources/AppIcon.icns"

# Bundle the web app, backend server, and starter sample vault
cp "${ROOT_DIR}/server.py" "${APP_BUNDLE}/Contents/Resources/app/server.py"
cp -R "${ROOT_DIR}/public" "${APP_BUNDLE}/Contents/Resources/app/public"
cp -R "${ROOT_DIR}/sample-vault" "${APP_BUNDLE}/Contents/Resources/app/sample-vault"

echo "4/5 Ad-hoc code signing Local Notes.app..."
codesign --force --deep --sign - "${APP_BUNDLE}"

echo "5/5 Creating distributable archive Local Notes-macOS.zip..."
ZIP_PATH="${ROOT_DIR}/Local Notes-macOS.zip"
rm -f "${ZIP_PATH}"
ditto -c -k --sequesterRsrc --keepParent "${APP_BUNDLE}" "${ZIP_PATH}"

echo "Done!"
echo "  App Bundle: ${APP_BUNDLE}"
echo "  Zip Archive: ${ZIP_PATH}"
