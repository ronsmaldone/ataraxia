# Ataraxia

A personal project planner for the Mac: a calendar for appointments and tasks, a task timeline, and a weekly checklist sorted by priority. It runs entirely on your own computer.

- One-time and repeating appointments, with prep and follow-up tasks that repeat along with them
- Tasks with sub-tasks, each with its own due date, reminder and priority (1 to 3, warm to cool colors)
- Task types that fill in standard sub-tasks and reminders, before and after, for tasks and appointments
- A parchment and brass steampunk look
- A Monday 8 am summary and reminders as Mac notifications
- Overdue tasks stay at the top until they're done or moved

## Install

Needs macOS 14 or later.

1. Download **Ataraxia.dmg** from the [latest release](https://github.com/ronsmaldone/ataraxia/releases/latest), open it, and drag Ataraxia to Applications.
2. Open Ataraxia. macOS will say it can't verify the app, because it isn't registered with Apple. Click **Done**, then go to **System Settings > Privacy & Security**, scroll down, and click **Open Anyway**. You only do this once.
3. If Ataraxia asks for Apple's command line tools (free, and needed to run it), click **Install**.
4. Choose **Start at Login** when asked, so reminders arrive even when Ataraxia is closed. You can change this later in the Ataraxia menu.

Ataraxia was called Planner in version 1.0. If you have that version, move the old Planner app to the Trash; your data and settings carry over.

To uninstall, turn off **Start at Login** in the Ataraxia menu, quit, and move Ataraxia to the Trash. Your data stays in the folder below until you delete it.

## Build it yourself

`mac/build.sh` makes `Ataraxia.app`, and `mac/installer.sh` makes `Ataraxia.dmg`. To use Ataraxia in a browser without the app, double-click **Start Ataraxia.command** and go to http://localhost:4848.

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
