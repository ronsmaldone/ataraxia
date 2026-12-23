let bad = 0, n = 0;
const eq = (got, want, name) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; print(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`); } };
const A = (date, recur, x) => ({ id: 'a', date, recur, ...x });
eq(L.monday('2026-12-27'), '2026-12-21', 'Sunday belongs to the week before');
eq(L.add('2026-03-07', 2), '2026-03-09', 'clock change');
eq(L.addMonths('2026-12-31', 2), '2027-02-28', 'month clamp');
eq(L.addMonths('2026-01-15', -1), '2025-12-15', 'month back');
eq(L.occurrences(A('2026-12-23'), '2026-12-01', '2026-12-31'), ['2026-12-23'], 'one time');
eq(L.occurrences(A('2026-12-23', { freq: 'daily', interval: 3, until: '2026-12-30' }), '2026-12-01', '2027-01-31'), ['2026-12-23', '2026-12-26', '2026-12-29'], 'daily');
eq(L.occurrences(A('2026-12-23', { freq: 'weekly', interval: 2, days: [1, 3] }), '2026-12-20', '2027-01-10'), ['2026-12-23', '2027-01-04', '2027-01-06'], 'every 2 weeks');
eq(L.occurrences(A('2026-12-23', { freq: 'weekly', interval: 1, days: [3] }, { exceptions: ['2026-12-30'] }), '2026-12-20', '2027-01-07'), ['2026-12-23', '2027-01-06'], 'skipped date');
eq(L.occurrences(A('2027-01-31', { freq: 'monthly', interval: 1 }), '2027-01-01', '2027-04-30'), ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30'], 'monthly 31st');
eq(L.occurrences(A('2026-12-08', { freq: 'monthlyWeekday', interval: 1 }), '2026-12-01', '2027-02-28'), ['2026-12-08', '2027-01-12', '2027-02-09'], '2nd Tuesday');
eq(L.occurrences(A('2026-12-29', { freq: 'monthlyWeekday', interval: 1 }), '2026-12-01', '2027-02-28'), ['2026-12-29', '2027-01-26', '2027-02-23'], 'last Tuesday');
eq(L.occurrences(A('2028-02-29', { freq: 'yearly', interval: 1 }), '2028-01-01', '2029-12-31'), ['2028-02-29', '2029-02-28'], 'leap day');
const T = (id, due, priority, x) => ({ id, title: id, due, priority, remindDays: null, subtasks: [], ...x });
const today = '2026-12-23', ids = l => l.map(i => i.id);
const st = { appointments: [A('2026-12-24', { freq: 'none' }), { ...A('2026-12-24', { freq: 'weekly' }), id: 'r' }, { ...A('2027-01-02'), id: 'later' }], tasks: [
  T('low', '2026-12-24', 3, { subtasks: [{ id: 's1', title: 's1', due: '2026-12-23', priority: null }, { id: 's2', title: 's2', due: '2026-12-26', priority: 1 }] }),
  T('late', '2026-12-10', 3), T('mid', '2026-12-25', 2), T('jan', '2027-01-01', 1), T('fin', '2026-12-22', 1, { done: true, doneAt: '2026-12-22' }), T('oldfin', '2026-12-10', 1, { done: true, doneAt: '2026-12-23' }),
] };
const W = n => ({ mode: 'weeks', n });
let c = L.checklist(st, W(1), today);
eq([c.from, c.to], ['2026-12-21', '2026-12-27'], 'week span');
eq(ids(c.overdue), ['late'], 'overdue'); eq(ids(c.open), ['s2', 'mid', 's1', 'low'], 'priority order, inherit and override');
eq(ids(c.done), ['oldfin', 'fin'], 'done stays'); eq(ids(c.appts), ['a'], 'one-time only');
c = L.checklist(st, W(2), today); eq(ids(c.open), ['s2', 'jan', 'mid', 's1', 'low'], '2 weeks'); eq(ids(c.done), ['oldfin', 'fin'], 'done unaffected by range'); eq(ids(c.appts), ['a', 'later'], 'appts 2 weeks');
eq(ids(L.checklist(st, { mode: 'days', n: 1 }, today).done), ['oldfin', 'fin'], 'done unaffected by day range');
eq(L.span({ mode: 'days', n: 10 }, today).to, '2027-01-01', 'days span');
const R = { tasks: [T('x', '2026-12-25', 1, { remindDays: 2 }), T('y', '2026-12-25', 1, { remindDays: 1 })], dismissed: {} };
eq(ids(L.reminders(R, today)), ['x'], 'reminder window'); R.dismissed['x|2026-12-25|2'] = true; eq(ids(L.reminders(R, today)), [], 'dismissed');
eq(L.fromType({ subtasks: [{ title: 'q', daysBefore: 7 }, { title: 'w', daysBefore: 1 }] }, '2026-12-27', today, () => 'i').map(s => s.due), ['2026-12-23', '2026-12-26'], 'template dates');
eq(L.columns([{ start: 0, end: 60 }, { start: 30, end: 90 }, { start: 60, end: 80 }, { start: 100, end: 120 }]).map(b => [b.col, b.cols]), [[0, 2], [1, 2], [0, 2], [0, 1]], 'columns');
eq(L.match('Quarterly Budget Review', 'bud rev'), true, 'search');
// pre and post tasks of repeating appointments
{
  let k = 0; const nid = () => 'n' + ++k, cp = x => JSON.parse(JSON.stringify(x)), day = '2026-12-23';
  const ty = { priority: 1, remindDays: 2, subtasks: [{ title: 'build', daysBefore: 7 }, { title: 'practice', daysBefore: 1, priority: 3 }, { title: 'thanks', phase: 'after', daysBefore: 2 }] };
  const dr = L.apptDrafts(ty, nid);
  eq(dr.map(d => [d.phase, d.n, d.subtasks.map(x => x.title)]), [['before', 0, ['build', 'practice']], ['after', 2, ['thanks']]], 'type makes prep and follow-up');
  eq(L.fromType(ty, '2027-01-10', day, nid).map(x => x.due), ['2027-01-03', '2027-01-09', '2027-01-12'], 'after steps on a plain task');
  const mk = () => ({ tasks: [], appointments: [{ id: 'm', title: 'Demo', date: '2026-12-25', recur: { freq: 'weekly', interval: 1, days: [5] }, plan: dr.map(d => L.draftPlan(d, 'Demo', '2026-12-25')) }] });
  let s = mk(); const a = () => s.appointments[0], on = (d, ph = 'before') => s.tasks.find(t => t.occDate === d && t.phase === ph), to = '2027-01-20';
  L.fill(s, to, day);
  eq(on('2026-12-25').title, 'Prepare for Demo', 'default name');
  eq(on('2026-12-25').subtasks.map(x => x.due), ['2026-12-23', '2026-12-24'], 'first date never starts in the past');
  eq(on('2027-01-15').subtasks.map(x => x.due), ['2027-01-08', '2027-01-14'], 'later dates keep the real gap');
  eq(on('2027-01-15', 'after').due, '2027-01-17', 'follow-up date');
  eq(L.fill(s, to, day), 0, 'filling twice adds nothing');
  eq(new Set(s.tasks.flatMap(t => [t.id, ...t.subtasks.map(x => x.id)])).size, s.tasks.reduce((n, t) => n + 1 + t.subtasks.length, 0), 'ids unique');
  // edit one date and carry it on
  on('2027-01-15').subtasks[0].done = true; on('2027-01-08').own = true; on('2027-01-08').title = 'mine';
  const t = on('2027-01-01'); t.title = 'New name'; t.subtasks.splice(0, 1); t.subtasks.push({ id: 'z', title: 'extra', priority: null, due: '2026-12-29', remindDays: null });
  L.carry(s, t, day);
  eq(on('2026-12-25').title, 'Prepare for Demo', 'earlier date unchanged'); eq(on('2027-01-08').title, 'mine', 'separately edited date unchanged');
  eq(on('2027-01-15').subtasks.map(x => [x.title, x.due, x.done]), [['practice', '2027-01-14', false], ['extra', '2027-01-12', false], ['build', '2027-01-08', true]], 'later date updated, checked step kept');
  L.fill(s, '2027-03-01', day); eq(on('2027-02-26').title, 'New name', 'new dates use the change');
  // skip, delete later
  L.skip(s, on('2027-01-22')); L.fill(s, '2027-03-01', day); eq(!on('2027-01-22'), true, 'skipped date stays gone');
  L.dropPlan(s, on('2027-01-29')); L.fill(s, '2027-03-01', day); eq([!!on('2027-01-15'), !!on('2027-01-29'), !!on('2027-02-05'), !!on('2027-02-05', 'after')], [true, false, false, true], 'delete from here on');
  // series changes
  s = mk(); L.fill(s, to, day); let old = cp(a()); on('2027-01-15').subtasks[0].done = true; a().recur.days = [1]; a().title = 'Talk'; L.resettle(s, a(), old, day); L.fill(s, to, day);
  eq([!!on('2027-01-08'), !!on('2027-01-15'), !!on('2027-01-11')], [false, true, true], 'moved to Mondays, started date kept'); eq(on('2027-01-11').title, 'Prepare for Talk', 'renamed');
  s = mk(); L.fill(s, to, day); old = cp(a()); a().recur = { freq: 'none' }; L.resettle(s, a(), old, day); eq(s.tasks.map(t => t.occDate), ['2026-12-25', '2026-12-25'], 'no longer repeats');
  s = mk(); a().recur = { freq: 'none' }; s.tasks = [L.planTask(a(), a().plan[0], '2026-12-25', day)]; delete s.tasks[0].planId; a().plan = []; old = cp(a()); a().recur = { freq: 'weekly', interval: 1, days: [5] }; L.resettle(s, a(), old, day); L.fill(s, to, day);
  eq(on('2027-01-01').subtasks.map(x => x.due), ['2026-12-25', '2026-12-31'], 'made repeating later: tasks repeat too');
  s = mk(); a().recur = { freq: 'yearly', interval: 1 }; L.fill(s, day, '2026-12-26'); eq(!!on('2027-12-25'), true, 'yearly always has the next date');
}
print(`${n - bad} of ${n} passed`); if (bad) throw new Error('failed');
