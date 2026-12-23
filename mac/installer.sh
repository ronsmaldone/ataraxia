#!/bin/bash
# Builds Planner.app and packs it into Planner.dmg.
set -euo pipefail
cd "$(dirname "$0")/.."
mac/build.sh
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
mkdir "$TMP/disk"
ditto Planner.app "$TMP/disk/Planner.app"
ln -s /Applications "$TMP/disk/Applications"
cat > "$TMP/disk/Read me first.txt" <<'TXT'
INSTALLING PLANNER

1. Drag Planner onto the Applications folder.
2. Open Planner from Applications. macOS will say it can't verify the app,
   because it isn't registered with Apple. Click Done.
3. Open System Settings > Privacy & Security, scroll down, and click
   Open Anyway. You only do this once.

Planner may ask for Apple's free command line tools. Click Install, then
Continue when they finish.
TXT
rm -f Planner.dmg
hdiutil create -quiet -volname Planner -srcfolder "$TMP/disk" -fs HFS+ -format UDZO Planner.dmg
hdiutil verify -quiet Planner.dmg
echo "Built $(pwd)/Planner.dmg"
