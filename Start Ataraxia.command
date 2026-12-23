#!/bin/bash
# Starts Ataraxia in the background (if it isn't running) and opens it in your browser.
cd "$(dirname "$0")" || exit 1
URL="http://localhost:4848"
LOG="$HOME/Library/Logs/Ataraxia.log"
up() { curl -s -m 2 "$URL/api/ping" | grep -q '"brief"'; }
if ! up; then
  nohup /usr/bin/python3 -u server.py >>"$LOG" 2>&1 &
  for _ in $(seq 20); do up && break; sleep 0.5; done
fi
if up; then
  [ -n "$PLANNER_NO_OPEN" ] || open "$URL"
  echo "Ataraxia is running at $URL. You can close this window."
else
  echo "Ataraxia didn't start. The last messages were:"; tail -5 "$LOG"
fi
