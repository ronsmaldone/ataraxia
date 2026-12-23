# Planner

A personal project planner for the Mac: a calendar for appointments and tasks, a task timeline, and a weekly checklist sorted by priority. It runs entirely on your own computer.

- One-time and repeating appointments, with prep and follow-up tasks attached
- Tasks with sub-tasks, each with its own due date, reminder and priority (1 to 3, warm to cool colors)
- Task types that fill in standard sub-tasks and reminders
- A Monday 8 am summary and reminders as Mac notifications
- Overdue tasks stay at the top until they're done or moved

## Install

Needs macOS 14 or later and Apple's command line tools (`xcode-select --install`).

1. Run `mac/build.sh`, then move the `Planner.app` it makes to Applications.
2. Double-click **Start at login.command** so reminders arrive even when the app is closed. Run it with `--remove` to undo.

To use it in a browser instead, double-click **Start Planner.command** and go to http://localhost:4848. After changing any files, repeat both install steps.

## Good to know

- **Data:** `~/Library/Application Support/PlannerApp/data.json`, with a daily backup beside it (last 30 days used).
- **If the Mac is asleep at 8 am**, the summary or reminder appears when it wakes.
- **Weeks run Monday to Sunday.** "2 weeks" and "3 weeks" count from this Monday; "Other" counts from today.
- **Prep and follow-up tasks on a repeating appointment** belong to the date you added them on, not to every repeat.

## For developers

`server.py` (Python standard library) stores data and sends notifications. `static/logic.js` holds date and list rules, `static/app.js` the interface.

    python3 tests/test_server.py
    /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc static/logic.js tests/test_logic.js
    python3 server.py --port 4849 --quiet --data /tmp/planner-test
