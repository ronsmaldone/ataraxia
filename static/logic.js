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

// A type's standard sub-tasks, dated back from the main due date but never earlier than today.
L.templateDue = (due, daysBefore, today) => {
  const d = L.add(due, -daysBefore);
  return d < today && due >= today ? today : d;
};
L.fromType = (type, due, today, newId) => type.subtasks.map(s => ({
  id: newId(), title: s.title, priority: s.priority || null, due: L.templateDue(due, s.daysBefore || 0, today), time: '',
  remindDays: s.remindDays ?? null, done: false, doneAt: '', auto: true, daysBefore: s.daysBefore || 0,
}));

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
