#!/bin/bash
# Builds Ataraxia.app and packs it into Ataraxia.dmg.
set -euo pipefail
cd "$(dirname "$0")/.."
mac/build.sh
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
mkdir "$TMP/disk"
ditto Ataraxia.app "$TMP/disk/Ataraxia.app"
ln -s /Applications "$TMP/disk/Applications"
cat > "$TMP/disk/Read me first.txt" <<'TXT'
INSTALLING ATARAXIA

1. Drag Ataraxia onto the Applications folder.
2. Open Ataraxia from Applications. macOS will say it can't verify the app,
   because it isn't registered with Apple. Click Done.
3. Open System Settings > Privacy & Security, scroll down, and click
   Open Anyway. You only do this once.

Ataraxia may ask for Apple's free command line tools. Click Install, then
Continue when they finish.
TXT
rm -f Ataraxia.dmg
hdiutil create -quiet -volname Ataraxia -srcfolder "$TMP/disk" -fs HFS+ -format UDZO Ataraxia.dmg
hdiutil verify -quiet Ataraxia.dmg
echo "Built $(pwd)/Ataraxia.dmg"
