#!/usr/bin/env python3
"""Ataraxia: a small local server. Stores data in a JSON file and sends macOS notifications.

Standard library only. Listens on this computer only (127.0.0.1).
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import threading
import time
from datetime import date, datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
DEFAULT_DATA = Path.home() / "Library" / "Application Support" / "PlannerApp"
NOTIFY_HOUR = 8
STATIC = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/app.css": ("app.css", "text/css; charset=utf-8"),
    "/logic.js": ("logic.js", "text/javascript; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
}
LISTS = ("tasks", "appointments", "types")


def starter_state():
    def sub(title, before, priority=None, remind=1):
        return {"title": title, "daysBefore": before, "priority": priority, "remindDays": remind}

    return {
        "rev": 1,
        "tasks": [],
        "appointments": [],
        "types": [
            {"id": "type-report", "name": "Report", "priority": 2, "remindDays": 2, "subtasks": [
                sub("Gather information", 7), sub("Write first draft", 4), sub("Review and revise", 1)]},
            {"id": "type-presentation", "name": "Presentation", "priority": 1, "remindDays": 3, "subtasks": [
                sub("Outline key points", 7), sub("Build slides", 3), sub("Practice out loud", 1)]},
        ],
        "settings": {"defaultRemind": 1, "openMonday": True},
        "dismissed": {},
    }


# ---------- when to notify (pure functions, covered by tests) ----------

def monday_of(d):
    return d - timedelta(days=d.weekday())


def parse_day(text):
    try:
        return datetime.strptime(text, "%Y-%m-%d").date()
    except (TypeError, ValueError):
        return None


def flatten(state):
    """Every task and sub-task as one flat list, with inherited priority filled in."""
    out = []
    for t in state.get("tasks", []):
        out.append({"id": t["id"], "title": t.get("title", ""), "parent": None, "priority": t.get("priority", 2),
                    "due": parse_day(t.get("due")), "remind": t.get("remindDays"), "done": bool(t.get("done"))})
        for s in t.get("subtasks", []):
            out.append({"id": s["id"], "title": s.get("title", ""), "parent": t.get("title", ""),
                        "priority": s.get("priority") or t.get("priority", 2),
                        "due": parse_day(s.get("due")), "remind": s.get("remindDays"), "done": bool(s.get("done"))})
    return [i for i in out if i["due"]]


def reminders_ready(state, now):
    """Reminders whose moment has arrived and whose item is still open and not past due."""
    ready = {}
    for i in flatten(state):
        if i["done"] or i["remind"] is None or i["due"] < now.date():
            continue
        at = datetime.combine(i["due"] - timedelta(days=int(i["remind"])), datetime.min.time()).replace(hour=NOTIFY_HOUR)
        if now >= at:
            ready["%s|%s|%s" % (i["id"], i["due"], i["remind"])] = i
    return ready


def latest_brief(now):
    """The Monday whose 8 am has most recently passed."""
    m = monday_of(now.date())
    if now < datetime.combine(m, datetime.min.time()).replace(hour=NOTIFY_HOUR):
        m -= timedelta(days=7)
    return m


def day_words(due, today):
    n = (due - today).days
    return "today" if n == 0 else "tomorrow" if n == 1 else "in %d days" % n


def plural(n, word):
    return "%d %s%s" % (n, word, "" if n == 1 else "s")


def brief_text(state, today):
    end = monday_of(today) + timedelta(days=6)
    open_items = [i for i in flatten(state) if not i["done"] and i["due"] <= end]
    open_items.sort(key=lambda i: (i["due"] >= today, i["priority"], i["due"]))
    late = sum(i["due"] < today for i in open_items)
    appts = [a for a in state.get("appointments", [])
             if (a.get("recur") or {}).get("freq", "none") == "none"
             and parse_day(a.get("date")) and today <= parse_day(a["date"]) <= end]
    head = plural(len(open_items), "task")
    if late:
        head += " (%d overdue)" % late
    head += ", " + plural(len(appts), "one-time appointment")
    top = "; ".join(i["title"] for i in open_items[:3])
    return head + (". First up: " + top if top else "")


# ---------- storage ----------

class Store:
    def __init__(self, folder, now=None):
        self.folder = Path(folder)
        self.folder.mkdir(parents=True, exist_ok=True)
        self.lock = threading.RLock()
        self.path = self.folder / "data.json"
        self.sent_path = self.folder / "sent.json"
        self.last_seen = 0.0
        self.state = self._load()
        now = now or datetime.now()
        try:
            self.sent = json.loads(self.sent_path.read_text("utf-8"))
        except (OSError, ValueError):
            # First run: don't announce a Monday that already went by.
            self.sent = {"brief": latest_brief(now).isoformat(), "reminders": {}}
            self._write(self.sent_path, self.sent)

    def _load(self):
        if not self.path.exists():
            state = starter_state()
            self._write(self.path, state)
            return state
        for candidate in [self.path] + sorted((self.folder / "backups").glob("*.json"), reverse=True):
            try:
                state = json.loads(candidate.read_text("utf-8"))
                if valid_state(state):
                    if candidate != self.path:
                        # Keep the unreadable file for inspection; never overwrite it.
                        keep = self.folder / ("data-unreadable-%d.json" % int(time.time()))
                        shutil.copy2(self.path, keep)
                        print("data.json was unreadable; restored %s, kept the original as %s" % (candidate.name, keep.name))
                        self._write(self.path, state)
                    return state
            except (OSError, ValueError):
                continue
        sys.exit("Ataraxia could not read %s and found no usable backup. Nothing was changed." % self.path)

    @staticmethod
    def _write(path, value):
        tmp = path.with_suffix(".tmp")
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(value, f, ensure_ascii=False, indent=1)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)

    def _backup(self):
        folder = self.folder / "backups"
        folder.mkdir(exist_ok=True)
        target = folder / (date.today().isoformat() + ".json")
        if not target.exists():
            shutil.copy2(self.path, target)
            for old in sorted(folder.glob("*.json"))[:-30]:
                old.unlink()

    def save(self, new, base_rev, now=None):
        """Returns the new revision, or None if someone else saved first."""
        now = now or datetime.now()
        with self.lock:
            if base_rev != self.state.get("rev"):
                return None
            # A reminder typed in after its moment has passed shows in the app, not as a pop-up seconds later.
            before = reminders_ready(self.state, now)
            fresh = [k for k in reminders_ready(new, now) if k not in before and k not in self.sent["reminders"]]
            self._backup()
            new["rev"] = base_rev + 1
            self._write(self.path, new)
            self.state = new
            if fresh:
                self.sent["reminders"].update({k: now.isoformat() for k in fresh})
                self._write(self.sent_path, self.sent)
            return new["rev"]

    def take_events(self, now):
        """What should be announced right now. Each thing is returned once."""
        with self.lock:
            events = []
            brief = latest_brief(now).isoformat()
            if brief > self.sent.get("brief", ""):
                self.sent["brief"] = brief
                events.append(("brief", "Your week", brief_text(self.state, now.date())))
            new = {k: i for k, i in reminders_ready(self.state, now).items() if k not in self.sent["reminders"]}
            if len(new) > 3:
                events.append(("reminder", "%d reminders" % len(new),
                               "; ".join("%s (%s)" % (i["title"], day_words(i["due"], now.date())) for i in new.values())))
            else:
                for i in new.values():
                    body = "Due " + day_words(i["due"], now.date())
                    if i["parent"]:
                        body += ". Part of " + i["parent"]
                    events.append(("reminder", i["title"], body))
            self.sent["reminders"].update({k: now.isoformat() for k in new})
            if events:
                self._write(self.sent_path, self.sent)
            return events


def valid_state(s):
    if not (isinstance(s, dict) and isinstance(s.get("rev"), int) and all(isinstance(s.get(k), list) for k in LISTS)):
        return False
    for k in LISTS:
        if not all(isinstance(x, dict) and isinstance(x.get("id"), str) for x in s[k]):
            return False
    return all(isinstance(t.get("subtasks"), list)
               and all(isinstance(x, dict) and isinstance(x.get("id"), str) for x in t["subtasks"]) for t in s["tasks"])


# ---------- macOS ----------

def notify(title, body):
    # Text goes in as arguments, so task names can't be read as script.
    r = subprocess.run(["osascript", "-e", "on run argv", "-e",
                        'display notification (item 2 of argv) with title "Ataraxia" subtitle (item 1 of argv) sound name "Glass"',
                        "-e", "end run", title, body], capture_output=True, text=True)
    if r.returncode:
        print("Notification failed:", r.stderr.strip())
    return r.returncode == 0


def scheduler(store, port):
    while True:
        try:
            for kind, title, body in store.take_events(datetime.now()):
                notify(title, body)
                tab_open = time.time() - store.last_seen < 150
                if kind == "brief" and store.state.get("settings", {}).get("openMonday", True) and not tab_open:
                    # The Mac app if there is one, otherwise the browser.
                    if subprocess.run(["open", "-b", "local.planner.app"], capture_output=True).returncode:
                        subprocess.run(["open", "http://localhost:%d/#brief" % port])
        except Exception as e:  # keep reminding even if one round goes wrong
            print("Reminder check failed:", repr(e))
        time.sleep(20)


# ---------- web ----------

def make_handler(store, port):
    hosts = {"localhost:%d" % port, "127.0.0.1:%d" % port}

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def reply(self, code, body, kind="application/json; charset=utf-8"):
            if not isinstance(body, bytes):
                body = json.dumps(body, ensure_ascii=False).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("X-Frame-Options", "DENY")
            self.end_headers()
            self.wfile.write(body)

        def allowed(self):
            # Other websites must not be able to read or change the data.
            origin = self.headers.get("Origin")
            ok = self.headers.get("Host") in hosts and (not origin or origin in {"http://" + h for h in hosts})
            if not ok:
                self.reply(403, {"error": "Not allowed"})
            return ok

        def do_GET(self):
            if not self.allowed():
                return
            path = self.path.split("?")[0]
            if path in STATIC:
                name, kind = STATIC[path]
                return self.reply(200, (HERE / "static" / name).read_bytes(), kind)
            if path == "/api/state":
                with store.lock:
                    return self.reply(200, store.state)
            if path == "/api/ping":
                store.last_seen = time.time()
                with store.lock:
                    return self.reply(200, {"rev": store.state["rev"], "brief": store.sent["brief"]})
            self.reply(404, {"error": "Not found"})

        def do_POST(self):
            if not self.allowed():
                return
            if "application/json" not in (self.headers.get("Content-Type") or ""):
                return self.reply(415, {"error": "Expected JSON"})
            try:
                size = int(self.headers.get("Content-Length") or 0)
                if size > 50_000_000:
                    return self.reply(413, {"error": "Too large"})
                body = json.loads(self.rfile.read(size) or b"{}")
            except ValueError:
                return self.reply(400, {"error": "Bad JSON"})
            if self.path == "/api/state":
                if not valid_state(body):
                    return self.reply(400, {"error": "That data doesn't look like a planner file"})
                rev = store.save(body, body["rev"])
                return self.reply(409, {"error": "Changed elsewhere"}) if rev is None else self.reply(200, {"rev": rev})
            if self.path == "/api/test-notification":
                return self.reply(200, {"ok": notify("Test", "Notifications from Ataraxia are working.")})
            self.reply(404, {"error": "Not found"})

    return Handler


def main():
    p = argparse.ArgumentParser(description="Ataraxia")
    p.add_argument("--port", type=int, default=4848)
    p.add_argument("--data", default=str(DEFAULT_DATA), help="folder for the data file")
    p.add_argument("--quiet", action="store_true", help="no notifications (for testing)")
    a = p.parse_args()
    # Claim the port first: a second copy must stop before it touches the data.
    try:
        server = ThreadingHTTPServer(("127.0.0.1", a.port), BaseHTTPRequestHandler)
    except OSError as e:
        sys.exit("Could not use port %d (%s). Ataraxia may already be running." % (a.port, e.strerror))
    store = Store(a.data)
    server.RequestHandlerClass = make_handler(store, a.port)
    server.daemon_threads = True
    if not a.quiet:
        threading.Thread(target=scheduler, args=(store, a.port), daemon=True).start()
    print("Ataraxia is running at http://localhost:%d  (data: %s)" % (a.port, a.data), flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
