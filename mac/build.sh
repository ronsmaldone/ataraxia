#!/bin/bash
# Builds Planner.app next to the Planner source. Needs Xcode or its command line tools.
set -euo pipefail
cd "$(dirname "$0")/.."
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
A="$TMP/Planner.app/Contents"
mkdir -p "$A/MacOS" "$A/Resources/planner/static" "$TMP/icon.iconset"
# One app for both Apple silicon and Intel Macs.
for arch in arm64 x86_64; do swiftc -O -target "$arch-apple-macos14.0" mac/main.swift -o "$TMP/$arch" & done
wait
lipo -create "$TMP/arm64" "$TMP/x86_64" -o "$A/MacOS/Planner"
swiftc mac/icon.swift -o "$TMP/icon" && "$TMP/icon" "$TMP/icon.iconset"
iconutil -c icns "$TMP/icon.iconset" -o "$A/Resources/Planner.icns"
cp server.py "Start at login.command" "$A/Resources/planner/"; cp static/* "$A/Resources/planner/static/"
cat > "$A/Info.plist" <<XML
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>Planner</string>
<key>CFBundleIdentifier</key><string>local.planner.app</string>
<key>CFBundleExecutable</key><string>Planner</string>
<key>CFBundleIconFile</key><string>Planner</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>CFBundleVersion</key><string>1</string>
<key>LSMinimumSystemVersion</key><string>14.0</string>
<key>LSApplicationCategoryType</key><string>public.app-category.productivity</string>
<key>NSHighResolutionCapable</key><true/>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
XML
xattr -cr "$TMP/Planner.app"
codesign --force --sign - "$TMP/Planner.app"
codesign --verify --strict "$TMP/Planner.app"
rm -rf Planner.app
ditto "$TMP/Planner.app" Planner.app
echo "Built $(pwd)/Planner.app"
