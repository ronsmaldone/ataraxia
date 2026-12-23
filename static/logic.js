// Dates, repeats, checklists. No page code here, so it can be tested on its own.
// Days are 'YYYY-MM-DD' strings; arithmetic goes through UTC day numbers so clock changes can't shift a date.
const L = {};
L.toN = d => { const [y, m, x] = d.split('-').map(Number); return Date.UTC(y, m - 1, x) / 864e5; };
L.fromN = n => new Date(n * 864e5).toISOString().slice(0, 10);
L.add = (d, n) => L.fromN(L.toN(d) + n);
L.diff = (a, b) => L.toN(a) - L.toN(b);
L.dow = d => new Date(L.toN(d) * 864e5).getUTCDay(); // 0 = Sunday
L.monday = d => L.add(d, -((L.dow(d) + 6) % 7));
L.parts = d => d.split('-').map(Number);
L.daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
L.isDay = d => /^\d{4}-\d\d-\d\d$/.test(d || '') && !isNaN(L.toN(d)) && L.fromN(L.toN(d)) === d;
L.addMonths = (d, n) => {
  const [y, m, x] = L.parts(d), i = y * 12 + m - 1 + n, yy = Math.floor(i / 12), mm = i % 12 + 1;
  return `${yy}-${String(mm).padStart(2, '0')}-${String(Math.min(x, L.daysIn(yy, mm))).padStart(2, '0')}`;
};
L.mins = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
L.clock = n => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;

L.repeats = a => !!(a.recur && a.recur.freq && a.recur.freq !== 'none');

L.occursOn = (a, d) => {
  if (!L.repeats(a)) return d === a.date;
  const r = a.recur, every = Math.max(1, r.interval || 1);
  if (d < a.date || (r.until && d > r.until) || (a.exceptions || []).includes(d)) return false;
  if (r.freq === 'daily') return L.diff(d, a.date) % every === 0;
  if (r.freq === 'weekly') {
    const days = r.days && r.days.length ? r.days : [L.dow(a.date)];
    return days.includes(L.dow(d)) && (L.diff(L.monday(d), L.monday(a.date)) / 7) % every === 0;
  }
  const [y, m, x] = L.parts(d), [ay, am, ax] = L.parts(a.date), months = (y - ay) * 12 + m - am;
  // The 29th to 31st fall back to the last day of shorter months.
  const sameDay = x === Math.min(ax, L.daysIn(y, m));
  if (r.freq === 'monthly') return months % every === 0 && sameDay;
  if (r.freq === 'monthlyWeekday') {
    if (months % every || L.dow(d) !== L.dow(a.date)) return false;
    const nth = Math.ceil(ax / 7);
    return nth === 5 ? x + 7 > L.daysIn(y, m) : Math.ceil(x / 7) === nth; // a 5th weekday means "the last one"
  }
  if (r.freq === 'yearly') return m === am && (y - ay) % every === 0 && sameDay;
  return false;
};
L.occurrences = (a, from, to) => {
  if (!L.repeats(a)) return a.date >= from && a.date <= to ? [a.date] : [];
  const out = [], end = Math.min(L.toN(to), a.recur.until ? L.toN(a.recur.until) : Infinity);
  for (let n = Math.max(L.toN(from), L.toN(a.date)); n <= end; n++) if (L.occursOn(a, L.fromN(n))) out.push(L.fromN(n));
  return out;
};

// Tasks and sub-tasks as one flat list. A sub-task without its own priority takes its main task's.
L.items = state => state.tasks.flatMap(t => {
  const base = { taskId: t.id, apptId: t.apptId || null };
  return [
    { ...base, id: t.id, sub: false, title: t.title, parent: '', priority: t.priority, due: t.due, time: t.time || '', remindDays: t.remindDays, done: !!t.done, doneAt: t.doneAt || '' },
    ...t.subtasks.map(s => ({ ...base, id: s.id, sub: true, title: s.title, parent: t.title, priority: s.priority || t.priority, due: s.due, time: s.time || '', remindDays: s.remindDays, done: !!s.done, doneAt: s.doneAt || '' })),
  ];
});
L.late = (i, today) => !i.done && i.due < today;
L.byUrgency = (a, b) => a.priority - b.priority || (a.due < b.due ? -1 : a.due > b.due ? 1 : 0) || (a.time || '99').localeCompare(b.time || '99') || a.title.localeCompare(b.title);

// range: {mode:'weeks', n} starts on this week's Monday; {mode:'days', n} starts today.
L.span = (range, today) => {
  const from = range.mode === 'weeks' ? L.monday(today) : today;
  return { from, to: L.add(from, (range.mode === 'weeks' ? range.n * 7 : range.n) - 1) };
};
L.checklist = (state, range, today) => {
  const { from, to } = L.span(range, today), all = L.items(state);
  const doneFrom = L.monday(today); // anything finished this week stays visible whichever range is picked
  return {
    from, to,
    overdue: all.filter(i => L.late(i, today)).sort(L.byUrgency),
    open: all.filter(i => !i.done && i.due >= today && i.due <= to).sort(L.byUrgency),
    done: all.filter(i => i.done && ((i.due >= doneFrom && i.due <= to) || (i.doneAt >= doneFrom && i.doneAt <= to))).sort(L.byUrgency),
    appts: state.appointments.filter(a => !L.repeats(a) && a.date >= (from > today ? from : today) && a.date <= to)
      .sort((a, b) => (a.date + (a.start || '')).localeCompare(b.date + (b.start || ''))),
  };
};
L.reminders = (state, today) => L.items(state).filter(i => !i.done && i.remindDays != null && i.due >= today
  && L.diff(i.due, today) <= i.remindDays && !(state.dismissed || {})[`${i.id}|${i.due}|${i.remindDays}`])
  .sort((a, b) => a.due.localeCompare(b.due) || L.byUrgency(a, b));

// A type's standard sub-tasks, dated from the main due date but never earlier than today.
// Steps marked phase 'after' count forward from it; daysBefore is then the number of days after.
L.templateDue = (due, daysBefore, today) => {
  const d = L.add(due, -daysBefore);
  return d < today && due >= today ? today : d;
};
L.back = s => s.phase === 'after' ? -(s.daysBefore || 0) : s.daysBefore || 0;
L.fromType = (type, due, today, newId) => type.subtasks.map(s => ({
  id: newId(), title: s.title, priority: s.priority || null, due: L.templateDue(due, L.back(s), today), time: '',
  remindDays: s.remindDays ?? null, done: false, doneAt: '', auto: true, daysBefore: L.back(s),
}));

/* Pre and post tasks of appointments.
   A repeating appointment has a plan: one entry per pre or post task, with dates as days from the
   appointment (off: -3 is three days before). Each date in the series gets its own real task from it,
   marked planId + occDate, so it can be checked off, edited or skipped without touching the others. */
L.prepTitle = (phase, title) => `${phase === 'after' ? 'Follow up on' : 'Prepare for'} ${title}`;
// What tagging an appointment with a type adds: one prep task and one follow-up task. n = days before or after.
L.apptDrafts = (type, newId) => ['before', 'after'].flatMap(phase => {
  const subs = type.subtasks.filter(s => (s.phase || 'before') === phase);
  if (!subs.length && (phase === 'after' || type.subtasks.length)) return [];
  return [{ id: newId(), auto: true, phase, title: '', priority: type.priority, remindDays: type.remindDays ?? null,
    n: phase === 'after' ? Math.max(...subs.map(s => s.daysBefore || 0)) : 0,
    subtasks: subs.map(s => ({ id: newId(), title: s.title, priority: s.priority || null, remindDays: s.remindDays ?? null, n: s.daysBefore || 0 })) }];
});
L.draftPlan = (d, apptTitle, from) => {
  const sign = d.phase === 'after' ? 1 : -1;
  return { id: d.id, phase: d.phase, title: d.title.trim() || L.prepTitle(d.phase, apptTitle), notes: '', priority: d.priority, remindDays: d.remindDays, time: '', typeId: '', off: sign * d.n || 0, from,
    subtasks: d.subtasks.filter(s => s.title.trim()).map(s => ({ id: s.id, title: s.title.trim(), priority: s.priority, remindDays: s.remindDays, time: '', off: sign * s.n || 0 })) };
};
L.planTask = (a, p, occ, today) => {
  const id = `${p.id}@${occ}`, due = off => L.templateDue(occ, -off, today); // the same id in every window, so nothing is added twice
  return { id, planId: p.id, apptId: a.id, occDate: occ, phase: p.phase, title: p.title, notes: p.notes || '', priority: p.priority, due: due(p.off), off: p.off, time: p.time || '', remindDays: p.remindDays, typeId: p.typeId || '', done: false, doneAt: '',
    subtasks: p.subtasks.map(s => ({ id: `${id}/${s.id}`, tpl: s.id, title: s.title, priority: s.priority || null, due: due(s.off), off: s.off, time: s.time || '', remindDays: s.remindDays, done: false, doneAt: '' })) };
};
L.key = t => `${t.planId}|${t.occDate}`;
// Adds the missing tasks for every date up to `to`, and always for the next date. Returns how many.
L.fill = (s, to, today, dry) => {
  const have = new Set(s.tasks.filter(t => t.planId).map(L.key)), out = [];
  for (const a of s.appointments) if (L.repeats(a)) for (const p of a.plan || []) {
    const lead = Math.max(0, -p.off, ...p.subtasks.map(k => -k.off)), from = p.from > today ? p.from : today;
    const step = { daily: 1, weekly: 7, yearly: 366 }[a.recur.freq] || 31;
    const end = [L.add(to, lead), L.add(from, step * Math.max(1, a.recur.interval || 1))].sort()[1];
    for (const occ of L.occurrences(a, from, end)) {
      const k = `${p.id}|${occ}`;
      if (!have.has(k) && !(a.skips || []).includes(k)) out.push(L.planTask(a, p, occ, today));
    }
  }
  if (!dry) s.tasks.push(...out);
  return out.length;
};
const untouched = t => t.planId && !t.own && !t.done && !t.subtasks.some(k => k.done);
// Makes this date's version of a task the one used from here on. Finished and separately edited dates stay.
L.carry = (s, t, today) => {
  const a = s.appointments.find(x => x.id === t.apptId); if (!a) return;
  const off = x => x.off ?? L.diff(x.due, t.occDate), old = (a.plan ||= []).findIndex(p => p.id === t.planId);
  t.planId ||= 'p-' + t.id; delete t.own;
  t.subtasks.forEach(k => { k.tpl ||= k.id; });
  const p = { id: t.planId, phase: t.phase || 'before', title: t.title, notes: t.notes || '', priority: t.priority, remindDays: t.remindDays, time: t.time || '', typeId: t.typeId || '', off: off(t), from: old < 0 ? t.occDate : a.plan[old].from,
    subtasks: t.subtasks.map(k => ({ id: k.tpl, title: k.title, priority: k.priority, remindDays: k.remindDays, time: k.time || '', off: off(k) })) };
  if (old < 0) a.plan.push(p); else a.plan[old] = p;
  for (const k of s.tasks) if (k !== t && k.planId === p.id && k.occDate > t.occDate && !k.done && !k.own) {
    const now = L.planTask(a, p, k.occDate, today), was = k.subtasks;
    const subs = now.subtasks.map(n => { const w = was.find(x => x.tpl === n.tpl); return w && w.done ? w : w ? { ...n, id: w.id } : n; });
    Object.assign(k, now, { id: k.id, subtasks: subs.concat(was.filter(w => w.done && !subs.includes(w))) });
  }
};
L.skip = (s, t) => {
  const a = s.appointments.find(x => x.id === t.apptId);
  if (a && t.planId) (a.skips ||= []).push(L.key(t));
  s.tasks = s.tasks.filter(k => k.id !== t.id);
};
L.dropPlan = (s, t) => {
  const a = s.appointments.find(x => x.id === t.apptId);
  if (a) a.plan = (a.plan || []).filter(p => p.id !== t.planId);
  s.tasks = s.tasks.filter(k => k.id !== t.id && !(k.planId === t.planId && k.occDate > t.occDate && untouched(k)));
};
L.loosen = t => { delete t.off; t.subtasks.forEach(k => { delete k.off; }); }; // its dates no longer follow the appointment
// After an appointment is saved: line its tasks up with the new dates, repeat rule and name.
L.resettle = (s, a, old, today) => {
  if (!old) return;
  const mine = s.tasks.filter(t => t.apptId === a.id), moved = a.date !== old.date;
  if (old.title !== a.title) for (const x of [...mine, ...a.plan]) if (x.title === L.prepTitle(x.phase, old.title)) x.title = L.prepTitle(x.phase, a.title);
  if (!L.repeats(a)) {
    if (L.repeats(old)) {
      s.tasks = s.tasks.filter(t => !(t.apptId === a.id && untouched(t) && t.occDate >= today && t.occDate !== a.date));
      mine.forEach(t => { delete t.planId; delete t.own; }); a.plan = [];
    } else mine.forEach(t => { t.occDate = a.date; if (moved) L.loosen(t); });
    return;
  }
  if (!L.repeats(old)) {
    const occ = L.occurrences(a, a.date, L.add(a.date, 800))[0] || a.date;
    for (const t of mine) if (!t.done) {
      for (const x of [t, ...t.subtasks]) { x.off ??= L.diff(x.due, old.date); if (occ !== old.date && !x.done) x.due = L.templateDue(occ, -x.off, today); }
      t.occDate = occ; L.carry(s, t, today);
    }
  }
  if (moved) a.plan.forEach(p => { if (p.from === old.date) p.from = a.date; });
  s.tasks = s.tasks.filter(t => !(t.apptId === a.id && untouched(t) && t.occDate >= today && !L.occursOn(a, t.occDate)));
};

L.match = (text, q) => q.toLowerCase().split(/\s+/).filter(Boolean).every(w => text.toLowerCase().includes(w));

// Side-by-side columns for things that overlap in time. Each block has start/end in minutes.
L.columns = blocks => {
  blocks.sort((a, b) => a.start - b.start || b.end - a.end);
  let group = [], groupEnd = -1;
  const close = () => { const n = Math.max(0, ...group.map(b => b.col + 1)); group.forEach(b => b.cols = n); group = []; };
  for (const b of blocks) {
    if (b.start >= groupEnd) { close(); groupEnd = -1; }
    const used = new Set(group.filter(g => g.end > b.start).map(g => g.col));
    b.col = 0; while (used.has(b.col)) b.col++;
    group.push(b); groupEnd = Math.max(groupEnd, b.end);
  }
  close();
  return blocks;
};
if (typeof module !== 'undefined') module.exports = L;
