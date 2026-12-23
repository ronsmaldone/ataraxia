#!/bin/bash
# Makes Ataraxia start whenever you log in, so reminders and the Monday summary always run.
# Run "Start at login.command --remove" to undo. Your data is never touched.
LABEL="local.planner"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
APP="$HOME/Library/Application Support/PlannerApp/app"
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null
if [ "$1" = "--remove" ]; then rm -f "$PLIST"; echo "Ataraxia no longer starts at login."; exit; fi
cd "$(dirname "$0")" || exit 1
# A copy goes in Application Support because background programs can't read the Desktop.
mkdir -p "$APP/static" "$HOME/Library/LaunchAgents" || exit 1
cp server.py "$APP/" && cp static/* "$APP/static/" || exit 1
cat > "$PLIST" <<XML
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>$LABEL</string>
<key>ProgramArguments</key><array><string>/usr/bin/python3</string><string>-u</string><string>$APP/server.py</string></array>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><true/>
<key>ThrottleInterval</key><integer>30</integer>
<key>StandardOutPath</key><string>$HOME/Library/Logs/Ataraxia.log</string>
<key>StandardErrorPath</key><string>$HOME/Library/Logs/Ataraxia.log</string>
</dict></plist>
XML
# Stop a copy started by hand, so the login version can take over the address.
pkill -u "$(id -u)" -f "[Pp]ython[^ ]* -u server.py$" 2>/dev/null
pkill -u "$(id -u)" -f "[Pp]ython[^ ]* -B -u .*/(Planner|Ataraxia).app/Contents/Resources/planner/server.py$" 2>/dev/null
sleep 1
if launchctl bootstrap "gui/$(id -u)" "$PLIST"; then
  for _ in $(seq 40); do curl -s -m 2 http://localhost:4848/api/ping | grep -q '"brief"' && break; sleep 1; done
  [ -n "$PLANNER_NO_OPEN" ] || open http://localhost:4848
  echo "Done. Ataraxia now starts at login. You can close this window."
else
  echo "macOS refused to add Ataraxia to login."
  exit 1
fi
