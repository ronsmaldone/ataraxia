import json, sys, tempfile, unittest
from datetime import datetime
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server as S

def task(id="t1", due="2026-12-30", remind=2, **k):
    return dict({"id": id, "title": id, "priority": 2, "due": due, "remindDays": remind, "done": False, "subtasks": []}, **k)

class T(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.store = S.Store(self.dir.name, now=datetime(2026, 12, 23, 10))
    def tearDown(self): self.dir.cleanup()
    def put(self, tasks, now=datetime(2026, 12, 23, 10), **k):
        s = json.loads(json.dumps(self.store.state)); s["tasks"] = tasks; s.update(k)
        return self.store.save(s, s["rev"], now=now)

    def test_monday_brief_once_at_8(self):
        e = self.store.take_events
        self.assertEqual(e(datetime(2026, 12, 23, 10)), [])
        self.assertEqual(e(datetime(2026, 12, 28, 7, 59)), [])
        self.assertEqual([x[0] for x in e(datetime(2026, 12, 28, 8, 0))], ["brief"])
        self.assertEqual(e(datetime(2026, 12, 28, 8, 1)), [])
        self.assertEqual([x[0] for x in e(datetime(2027, 1, 5, 9))], ["brief"])  # Mac was off on Monday

    def test_brief_text(self):
        self.put([task("low", "2026-12-29", None, priority=3), task("high", "2026-12-31", None, priority=1),
                  task("late", "2026-12-20", None, priority=3), task("next", "2027-01-05", None)],
                 appointments=[{"id": "a", "date": "2026-12-30", "recur": {"freq": "none"}},
                               {"id": "b", "date": "2026-12-30", "recur": {"freq": "weekly"}}])
        self.assertEqual(S.brief_text(self.store.state, datetime(2026, 12, 28).date()),
                         "3 tasks (1 overdue), 1 one-time appointment. First up: late; high; low")

    def test_reminder_day_and_once(self):
        self.put([task()])
        kinds = lambda n: [x[1:] for x in self.store.take_events(n) if x[0] == "reminder"]
        self.assertEqual(kinds(datetime(2026, 12, 28, 7, 59)), [])
        self.assertEqual(kinds(datetime(2026, 12, 28, 8)), [("t1", "Due in 2 days")])
        self.assertEqual(kinds(datetime(2026, 12, 28, 9)), [])

    def test_changed_days_and_subtask(self):
        self.put([task(remind=None, subtasks=[{"id": "s1", "title": "sub", "due": "2026-12-26", "remindDays": 1, "done": False}])])
        self.assertEqual(self.store.take_events(datetime(2026, 12, 25, 8)), [("reminder", "sub", "Due tomorrow. Part of t1")])

    def test_done_and_past_due_are_silent(self):
        self.put([task(done=True), task("t2", "2026-12-26")])
        self.assertFalse([x for x in self.store.take_events(datetime(2026, 12, 29, 9)) if x[0] == "reminder"])

    def test_new_task_inside_window_does_not_pop_up(self):
        self.put([task(due="2026-12-24")])
        self.assertEqual(self.store.take_events(datetime(2026, 12, 23, 10, 1)), [])

    def test_conflict_and_recovery(self):
        self.assertEqual(self.put([task()]), 2)
        self.assertIsNone(self.store.save(dict(self.store.state), 1))
        self.put([task(), task("t2")])
        (Path(self.dir.name) / "data.json").write_text("{broken")
        again = S.Store(self.dir.name)
        self.assertTrue(S.valid_state(again.state))
        self.assertEqual(len(list(Path(self.dir.name).glob("data-unreadable*"))), 1)

unittest.main()
