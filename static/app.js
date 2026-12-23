'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const clone = x => JSON.parse(JSON.stringify(x));
const uid = () => crypto.randomUUID();
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const fmt = (d, o) => new Intl.DateTimeFormat(undefined, { timeZone: 'UTC', ...o }).format(new Date(L.toN(d) * 864e5));
const short = d => fmt(d, { weekday: 'short', month: 'short', day: 'numeric', ...(d.slice(0, 4) !== today().slice(0, 4) && { year: 'numeric' }) });
const md = d => fmt(d, { month: 'short', day: 'numeric' });
const clock = t => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'AM' : 'PM'}`; };
const tiny = t => clock(t).replace(' AM', 'a').replace(' PM', 'p');
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const near = d => { const n = L.diff(d, today()); return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n === -1 ? 'Yesterday' : short(d); };
const okDay = d => L.isDay(d) && d >= '2000-01-01';

/* ---------- saving ----------
   Every change is a small function on the data. If another window saved first,
   the newest copy is fetched and the waiting changes are applied on top of it. */
let base, state, pending = [], saving = false, offline = false;
const api = async (path, body) => {
  const r = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, data: await r.json() };
};
const rebuild = () => { state = clone(base); pending.forEach(f => f(state)); };
function mutate(fn, quiet) { if (!quiet) dropUndo(); fn(state); pending.push(fn); render(); flush(); }
async function flush() {
  if (saving || !pending.length) return;
  saving = true;
  try {
    while (pending.length) {
      const sent = pending.length, next = clone(base);
      pending.forEach(f => f(next));
      const r = await api('/api/state', next);
      if (r.status === 200) { base = next; base.rev = r.data.rev; pending = pending.slice(sent); }
      else if (r.status === 409) { base = (await api('/api/state')).data; rebuild(); render(); }
      else { pending = []; noGrow = true; rebuild(); render(); toast(`That change couldn't be saved: ${r.data.error}`); }
      if (offline) { offline = false; render(); }
    }
  } catch { if (!offline) { offline = true; render(); } setTimeout(flush, 3000); }
  saving = false;
}
addEventListener('beforeunload', e => { if (pending.length) e.preventDefault(); });

// Repeating appointments get their tasks about six months ahead, or further when you look further.
let noGrow = false;
function grow() {
  const day = today(), [from, n] = calRange();
  const seen = { calendar: () => L.add(from, n - 1), timeline: () => L.add(ui.tlFrom, ui.tlDays - 1), week: () => L.span(ui.range, day).to }[ui.view]?.() || day;
  const to = [seen, L.add(day, 190)].sort()[1];
  if (noGrow || !L.fill(state, to, day, true)) return false;
  mutate(s => L.fill(s, to, day), true);
  return true;
}

let lastDay = today();
async function ping() {
  if (!base) return;
  try {
    const { data } = await api('/api/ping');
    if (offline && !pending.length) { offline = false; render(); }
    if (data.rev !== base.rev && !pending.length && !saving) { base = (await api('/api/state')).data; rebuild(); render(); }
    if (data.brief > (ui.briefSeen || '') && !$('#editor').open) showBrief(data.brief);
  } catch { if (!offline) { offline = true; render(); } }
  if (today() !== lastDay) { lastDay = today(); render(); }
}
function showBrief(day) { ui.briefSeen = day; ui.brief = true; ui.view = 'week'; ui.range = { mode: 'weeks', n: 1 }; render(); }

/* ---------- what you're looking at (remembered in this browser) ---------- */
const ui = Object.assign({ view: 'calendar', cal: 'month', tasks: true, appts: true, range: { mode: 'weeks', n: 1 }, days: 10, tlDays: 28, tlDone: false, filter: 'open' },
  (() => { try { return JSON.parse(localStorage.planner || '{}'); } catch { return {}; } })());
Object.assign(ui, { q: '', tq: '', cursor: today(), tlFrom: L.monday(today()), brief: false, qa: null });
const keepUi = () => { const { q, tq, cursor, tlFrom, brief, qa, ...rest } = ui; localStorage.planner = JSON.stringify(rest); };

/* ---------- lookups and shared changes ---------- */
const findTask = (s, id) => s.tasks.find(t => t.id === id);
const findAny = (s, id) => { for (const t of s.tasks) { if (t.id === id) return { t, x: t }; const x = t.subtasks.find(k => k.id === id); if (x) return { t, x }; } return {}; };
const findAppt = (s, id) => s.appointments.find(a => a.id === id);
const linked = (s, id, occ) => { const a = findAppt(s, id); return s.tasks.filter(t => t.apptId === id && (!occ || !a || !L.repeats(a) || t.occDate === occ)); };
const apptDay = t => { const a = findAppt(state, t.apptId); return a && (L.repeats(a) ? t.occDate : a.date); };
const apptLine = t => { const a = t.apptId && findAppt(state, t.apptId); return a ? `${t.phase === 'after' ? 'Follow-up to' : 'Prep for'} ${a.title}, ${short(apptDay(t))}` : ''; };

function shiftOffer(tasks, delta, withMain) {
  // After a date moves, offer to move the open work that hangs off it.
  const ids = tasks.flatMap(t => [...(withMain && !t.done ? [t.id] : []), ...t.subtasks.filter(s => !s.done).map(s => s.id)]);
  if (!delta || !ids.length) return;
  const by = `${plural(Math.abs(delta), 'day')} ${delta > 0 ? 'later' : 'earlier'}`;
  toast(withMain ? `Its ${plural(ids.length, 'open task and sub-task').replace('task and sub-task', ids.length === 1 ? 'task' : 'tasks and sub-task')} kept the old dates.` : `Its ${plural(ids.length, 'open sub-task')} kept the old dates.`, {
    ms: 12000, actions: [[`Move ${ids.length === 1 ? 'it' : 'them'} ${by} too`, () => mutate(s => ids.forEach(id => { const { x } = findAny(s, id); if (x) { x.due = L.add(x.due, delta); delete x.off; } }))]],
  });
}
function setDue(id, due, time) {
  const { t, x } = findAny(state, id); if (!x) return;
  const delta = L.diff(due, x.due), main = t === x, wasLate = L.late(x, today());
  mutate(s => { const { t, x } = findAny(s, id); if (x) { x.due = due; delete x.off; if (t.planId) t.own = true; if (time !== undefined) x.time = time; } });
  if (t.planId && !wasLate) toast('Moved for this date only.', { ms: 12000, actions: [['Do the same on later dates', () => carryOn(t.id)]] });
  if (main) shiftOffer([findTask(state, id)], delta);
}
const carryOn = id => { const day = today(); mutate(s => { const t = findTask(s, id); if (t) L.carry(s, t, day); }); };
async function toggle(id, el) {
  const { t, x } = findAny(state, id); if (!x) return;
  const at = el.getBoundingClientRect(), main = t === x;
  if (x.done) return mutate(s => { const { x } = findAny(s, id); if (x) { x.done = false; x.doneAt = ''; } });
  const open = main ? t.subtasks.filter(s => !s.done) : [];
  let all = false;
  if (open.length) {
    const pick = await ask(`${plural(open.length, 'sub-task')} still open`, `Finish “${t.title}” and check ${open.length === 1 ? 'it' : 'them'} off too?`, [['Cancel', null], ['Only the main task', 'one'], ['Check off everything', 'all', 'main']]);
    if (!pick) return;
    all = pick === 'all';
  }
  const day = today();
  mutate(s => { const { t, x } = findAny(s, id); if (!x) return; x.done = true; x.doneAt = day; if (all) t.subtasks.forEach(k => { if (!k.done) { k.done = true; k.doneAt = day; } }); });
  cheer(main, at, x.title);
  if (!main && !t.done && findTask(state, t.id).subtasks.every(s => s.done))
    toast(`That was the last sub-task of “${t.title}”.`, { ms: 12000, actions: [['Finish the main task', () => { const r = { left: innerWidth / 2, top: innerHeight / 2, width: 0, height: 0 }; mutate(s => { const k = findTask(s, t.id); if (k) { k.done = true; k.doneAt = today(); } }); cheer(true, r, t.title); }]] });
}
function withUndo(msg, fn) {
  const snap = clone({ tasks: state.tasks, appointments: state.appointments, types: state.types });
  mutate(fn);
  toast(msg, { undo: true, ms: 9000, actions: [['Undo', () => mutate(s => Object.assign(s, clone(snap)))]] });
}
function moveAppt(id, occ, date, start) {
  const a = findAppt(state, id); if (!a) return;
  const delta = L.diff(date, occ), len = a.start && a.end ? L.mins(a.end) - L.mins(a.start) : 0;
  const set = o => { o.date = date; if (start !== undefined) { o.start = start; o.end = start ? L.clock(Math.min(1439, L.mins(start) + (len || 60))) : ''; } };
  if (delta === 0 && start === undefined) return;
  if (!L.repeats(a)) {
    mutate(s => { const a = findAppt(s, id); if (a) { set(a); linked(s, id).forEach(t => { t.occDate = date; if (delta) L.loosen(t); }); } });
    shiftOffer(linked(state, id), delta, true);
  } else {
    const nid = uid();
    withUndo(`Moved this one only. The rest of “${a.title}” stays put.`, s => splitOff(s, id, occ, nid, set));
    shiftOffer(linked(state, nid), delta, true);
  }
}
function splitOff(s, id, occ, nid, set) {
  // One date of a repeating appointment becomes its own one-time appointment.
  const a = findAppt(s, id); if (!a) return;
  const one = { ...clone(a), id: nid, date: occ, recur: { freq: 'none' }, exceptions: [], plan: [], skips: [] };
  set(one);
  a.exceptions = [...(a.exceptions || []), occ];
  s.appointments.push(one);
  s.tasks.forEach(t => { if (t.apptId === id && t.occDate === occ) { t.apptId = nid; t.occDate = one.date; delete t.planId; delete t.own; if (one.date !== occ) L.loosen(t); } });
}

/* Safari's engine shows a made-up time in empty date and time boxes, so mark the empty ones and hide it. */
const markBlank = () => document.querySelectorAll('input[type=date], input[type=time]').forEach(i => i.classList.toggle('blank', !i.value));
new MutationObserver(markBlank).observe(document.body, { childList: true, subtree: true });
document.addEventListener('input', markBlank);

/* ---------- small pieces ---------- */
const check = (i, extra = '') => `<button type="button" class="check pr${i.priority} ${i.sub ? 'sub' : ''}" role="checkbox" aria-checked="${i.done}" aria-label="Done: ${esc(i.title)}" data-act="toggle" data-id="${i.id}" ${extra}></button>`;
const badge = p => `<span class="badge pr${p}" title="Priority ${p}">${p}</span>`;
const seg = (act, opts, now, cls = '') => `<span class="seg ${cls}">${opts.map(([v, l, c]) => `<button type="button" class="${c || ''}" data-act="${act}" data-v="${v}" aria-pressed="${String(v) === String(now)}">${l}</button>`).join('')}</span>`;
const dueText = i => L.late(i, today()) ? `${plural(L.diff(today(), i.due), 'day')} late` : near(i.due) + (i.time ? `, ${clock(i.time)}` : '');
function row(i, { child, noParent } = {}) {
  const t = findTask(state, i.taskId), bits = [];
  if (i.sub && !noParent) bits.push(`Part of ${i.parent}`);
  if (!i.sub && t.apptId) bits.push(apptLine(t));
  if (!i.sub && t.subtasks.length) bits.push(`${t.subtasks.filter(s => s.done).length} of ${plural(t.subtasks.length, 'sub-task')} done`);
  return `<div class="item ${i.done ? 'done' : ''} ${child ? 'child' : ''}">${check(i)}${badge(i.priority)}
    <div class="grow"><button type="button" class="name" data-act="edit" data-id="${i.taskId}">${esc(i.title)}</button>${bits.filter(Boolean).length ? `<small>${esc(bits.filter(Boolean).join(' · '))}</small>` : ''}</div>
    <span class="due ${L.late(i, today()) ? 'bad' : ''}">${dueText(i)}</span></div>`;
}
const fixRow = i => `<div class="fix"><span class="muted">Was due ${md(i.due)}. Move to</span>
  <button type="button" class="btn small" data-act="redate" data-id="${i.id}" data-d="${today()}">Today</button>
  <button type="button" class="btn small" data-act="redate" data-id="${i.id}" data-d="${L.add(today(), 1)}">Tomorrow</button>
  <button type="button" class="btn small" data-act="redate" data-id="${i.id}" data-d="${L.add(today(), 7)}">In a week</button>
  <input type="date" id="fix-${i.id}" min="${today()}" aria-label="New due date for ${esc(i.title)}"><button type="button" class="btn small" data-act="redatePick" data-id="${i.id}">Move</button>${findTask(state, i.taskId).planId ? `<button type="button" class="btn small" data-act="skip" data-id="${i.id}" title="Take it off the list for this date only">Skip this one</button>` : ''}</div>`;

/* ---------- drawing ---------- */
const ICON = {
  calendar: '<rect x="3" y="4.5" width="18" height="16" rx="2.5"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>', timeline: '<path d="M3 6h9M8 12h10M13 18h8"/>',
  week: '<path d="M4 6.5l1.5 1.5L8 5M4 13l1.5 1.5L8 11.5M4 19.5L5.500 21 8 18M12 6.500h9M12 13h9M12 19.500h9"/>', tasks: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
  types: '<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><path d="M17 14v6M14 17h6"/>',
  bell: '<path d="M6 16V10.500a6 6 0 0112 0V16l1.500 2h-15zM10 21h4"/>', settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
};
const GEAR = 'M20.28 10.58L22.94 10.83L22.94 13.17L20.28 13.42L19.53 15.72L21.54 17.48L20.16 19.38L17.86 18.01L15.91 19.44L16.50 22.04L14.26 22.76L13.21 20.31L10.79 20.31L9.74 22.76L7.50 22.04L8.09 19.44L6.14 18.01L3.84 19.38L2.46 17.48L4.47 15.72L3.72 13.42L1.06 13.17L1.06 10.83L3.72 10.58L4.47 8.28L2.46 6.52L3.84 4.62L6.14 5.99L8.09 4.56L7.50 1.96L9.74 1.24L10.79 3.69L13.21 3.69L14.26 1.24L16.50 1.96L15.91 4.56L17.86 5.99L20.16 4.62L21.54 6.52L19.53 8.28ZM12 7.6a4.4 4.4 0 100 8.8 4.4 4.4 0 000-8.8z';
let turns = 0; // the brass gear moves on a notch or more with everything you finish
const VIEWS = { calendar: 'Calendar', timeline: 'Task timeline', week: 'Weekly list', tasks: 'Tasks', types: 'Task types' };
const icon = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;

function render() {
  if (!state) return;
  keepUi();
  if (grow()) return;
  const now = today(), late = L.items(state).filter(i => L.late(i, now)).length, rem = L.reminders(state, now);
  $('#rail').innerHTML = `<div class="brand" style="--turn:${turns * 72}deg"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill-rule="evenodd" d="${GEAR}"/></svg><span class="lbl">Ataraxia</span></div>${Object.entries(VIEWS).map(([k, l]) => `${k === 'tasks' ? '<div class="rule"></div>' : ''}<button type="button" data-act="view" data-v="${k}" title="${l}" ${ui.view === k ? 'aria-current="page"' : ''}>${icon(k)}<span class="lbl">${l}</span>${k === 'week' && late ? `<span class="count" title="${late} overdue">${late}</span>` : ''}</button>`).join('')}
    <div class="grow"></div><button type="button" popovertarget="bell" title="Reminders">${icon('bell')}<span class="lbl">Reminders</span>${rem.length ? `<span class="count plain">${rem.length}</span>` : ''}</button>
    <button type="button" data-act="settings" title="Settings">${icon('settings')}<span class="lbl">Settings</span></button>`;
  $('#bell').innerHTML = `<h2>Reminders</h2>${rem.map(i => `<div class="item">${check(i)}<div class="grow"><button type="button" class="name" data-act="edit" data-id="${i.taskId}">${esc(i.title)}</button><small>Due ${near(i.due).replace(/^T/, 't')}${i.sub ? ` · Part of ${esc(i.parent)}` : ''}</small></div><button type="button" class="link" data-act="dismiss" data-k="${esc(`${i.id}|${i.due}|${i.remindDays}`)}">Dismiss</button></div>`).join('') || '<p class="muted" style="padding-top:6px">No reminders right now. They show up here, and as a Mac notification at 8 am, the number of days ahead you set on each task.</p>'}`;

  const el = document.activeElement, focus = el && el.id && $('#main').contains(el) ? el.id : null;
  const keep = $('#main [data-keep]'), pos = keep && keep.dataset.keep, top = keep && keep.scrollTop, left = keep && keep.scrollLeft;
  $('#main').innerHTML = (offline ? '<div class="banner bad">Ataraxia isn’t running, so changes aren’t being saved yet. Reopen Ataraxia and they’ll save by themselves.</div>' : '') + DRAW[ui.view]();
  const again = $('#main [data-keep]');
  if (again && again.dataset.keep === pos) { again.scrollTop = top; again.scrollLeft = left; }
  else if (again && again.classList.contains('week')) again.scrollTop = 7 * 46 - 8;
  if (focus) document.getElementById(focus)?.focus();
}
const addBtn = '<button type="button" class="btn main" data-act="new">New</button>';

/* calendar */
function entries(from, to) {
  const q = ui.q.trim(), out = {};
  const put = (d, e) => (out[d] ||= []).push(e);
  if (ui.appts) for (const a of state.appointments) if (!q || L.match(a.title, q)) for (const d of L.occurrences(a, from, to)) put(d, { a, d, time: a.start || '', end: a.end });
  if (ui.tasks) for (const i of L.items(state)) if (i.due >= from && i.due <= to && (!q || L.match(i.title, q))) put(i.due, { i, d: i.due, time: i.time });
  const rank = e => e.a ? 0 : e.i.priority;
  for (const d in out) out[d].sort((x, y) => (x.time ? 1 : 0) - (y.time ? 1 : 0) || x.time.localeCompare(y.time) || rank(x) - rank(y));
  return out;
}
function chip(e) {
  if (e.a) {
    const todo = linked(state, e.a.id, e.d).filter(t => !t.done).length;
    return `<div class="chip appt" draggable="true" data-act="editAppt" data-id="${e.a.id}" data-occ="${e.d}" data-drag="appt|${e.a.id}|${e.d}" title="${esc(e.a.title)}${e.a.location ? ', ' + esc(e.a.location) : ''}"><button type="button" class="t">${e.time ? `<small>${tiny(e.time)}</small> ` : ''}${esc(e.a.title)}</button>${todo ? `<small title="${plural(todo, 'open task')} for this appointment">☐ ${todo}</small>` : ''}</div>`;
  }
  const i = e.i;
  return `<div class="chip pr${i.priority} ${i.done ? 'done' : ''} ${L.late(i, today()) ? 'late' : ''}" draggable="true" data-act="edit" data-id="${i.taskId}" data-drag="item|${i.id}|${i.due}" title="Priority ${i.priority}: ${esc(i.title)}${i.sub ? ' (part of ' + esc(i.parent) + ')' : ''}${L.late(i, today()) ? ', overdue' : ''}">${check(i)}<button type="button" class="t">${i.time ? `<small>${tiny(i.time)}</small> ` : ''}${esc(i.title)}</button></div>`;
}
function calRange() {
  if (ui.cal === 'day') return [ui.cursor, 1];
  if (ui.cal === 'week') return [L.monday(ui.cursor), 7];
  const first = ui.cursor.slice(0, 8) + '01', from = L.monday(first), [y, m] = L.parts(first);
  return [from, Math.ceil((L.diff(first, from) + L.daysIn(y, m)) / 7) * 7];
}
function calTitle() {
  const [from, n] = calRange();
  return ui.cal === 'month' ? fmt(ui.cursor, { month: 'long', year: 'numeric' }) : ui.cal === 'day' ? fmt(from, { weekday: 'long', month: 'long', day: 'numeric' }) : `${md(from)} – ${md(L.add(from, n - 1))}, ${L.add(from, n - 1).slice(0, 4)}`;
}
function calBody() {
  const [from, n] = calRange(), days = [...Array(n).keys()].map(k => L.add(from, k)), by = entries(from, days[n - 1]), now = today();
  let html;
  if (ui.cal === 'month') {
    html = `<div class="month" data-keep="month${from}">${days.slice(0, 7).map(d => `<div class="head">${fmt(d, { weekday: 'short' })}</div>`).join('')}${days.map(d => {
      const list = by[d] || [], cut = list.length > 4 ? 3 : 4;
      return `<div class="cell ${d.slice(0, 7) !== ui.cursor.slice(0, 7) ? 'out' : ''} ${d === now ? 'now' : ''}" data-act="newAt" data-d="${d}" data-drop="${d}"><button type="button" class="num" data-act="goDay" data-d="${d}" aria-label="Open ${short(d)}">${+d.slice(8)}</button>${list.slice(0, cut).map(chip).join('')}${list.length > cut ? `<button type="button" class="more" data-act="goDay" data-d="${d}">${list.length - cut} more</button>` : ''}</div>`;
    }).join('')}</div>`;
  } else {
    const t = new Date(), mins = t.getHours() * 60 + t.getMinutes(), px = m => m * 46 / 60;
    html = `<div class="week" data-keep="cal${ui.cal}" style="--n:${n}"><div class="top"><div class="row"><div></div>${days.map(d => `<button type="button" class="dayhead ${d === now ? 'now' : ''}" data-act="goDay" data-d="${d}">${fmt(d, { weekday: 'short' })} <b>${+d.slice(8)}</b></button>`).join('')}</div>
      <div class="row"><div class="side">No time</div>${days.map(d => `<div class="allday" data-act="newAt" data-d="${d}" data-drop="${d}" data-untimed="1">${(by[d] || []).filter(e => !e.time).map(chip).join('')}</div>`).join('')}</div></div>
      <div class="row"><div class="hours">${[...Array(23).keys()].map(h => `<span style="top:${(h + 1) * 46}px">${clock(L.clock((h + 1) * 60))}</span>`).join('')}</div>${days.map(d => {
        const bl = L.columns((by[d] || []).filter(e => e.time).map(e => { const start = Math.min(L.mins(e.time), 1410); return { e, start, end: Math.max(start + 30, e.end ? L.mins(e.end) : 0) }; }));
        return `<div class="daycol" data-act="newAt" data-d="${d}" data-drop="${d}" data-timed="1">${d === now ? `<div class="nowline" style="top:${px(mins)}px"></div>` : ''}${bl.map(b => `<div class="block" style="top:${px(b.start)}px;height:${px(b.end - b.start)}px;left:${b.col / b.cols * 100}%;width:${100 / b.cols}%">${chip(b.e)}</div>`).join('')}</div>`;
      }).join('')}</div></div>`;
  }
  return html + (ui.q.trim() ? results() : '');
}
function results() {
  const q = ui.q.trim(), now = today(), hits = [];
  if (ui.appts) for (const a of state.appointments) if (L.match(a.title, q)) {
    const next = L.repeats(a) ? L.occurrences(a, now, L.add(now, 400))[0] || L.occurrences(a, a.date, L.add(a.date, 400))[0] || a.date : a.date;
    hits.push({ d: next, t: a.title, sub: L.repeats(a) ? `${short(next)}, repeats` : short(next), mark: '<span class="badge" style="background:var(--appt)">A</span>' });
  }
  if (ui.tasks) for (const i of L.items(state)) if (L.match(i.title, q)) hits.push({ d: i.due, t: i.title, sub: `${short(i.due)}${i.sub ? ', part of ' + i.parent : ''}${i.done ? ', done' : ''}`, mark: badge(i.priority) });
  hits.sort((a, b) => a.d.localeCompare(b.d));
  return `<aside class="results" aria-label="Search results"><h2>${plural(hits.length, 'match').replace('matchs', 'matches')}</h2>${hits.slice(0, 100).map(h => `<button type="button" data-act="jump" data-d="${h.d}"><span class="n">${h.mark}<b>${esc(h.t)}</b></span><small>${esc(h.sub)}</small></button>`).join('') || `<p class="muted">Nothing with that name${ui.tasks && ui.appts ? '' : `. ${ui.tasks ? 'Appointments are' : ui.appts ? 'Tasks are' : 'Both tasks and appointments are'} turned off`}.</p>`}</aside>`;
}

/* timeline */
function timeline() {
  const n = ui.tlDays, from = ui.tlFrom, to = L.add(from, n - 1), now = today(), w = 100 / n;
  const x = d => (L.diff(d, from) + .5) * w, inside = d => d >= from && d <= to;
  const tasks = state.tasks.filter(t => ui.tlDone || !t.done).sort((a, b) => a.due.localeCompare(b.due) || a.priority - b.priority);
  const all = L.items(state), of = t => all.filter(i => i.taskId === t.id);
  const shown = tasks.filter(t => { const l = of(t), ds = l.map(i => i.due); return ds.some(inside) || (ds.reduce((a, b) => a < b ? a : b) < from && t.due > to) || (l.some(i => L.late(i, now) && i.due < from) && inside(now)); });
  const bar = (a, b, cls) => b > a ? `<div class="${cls}" style="left:${x(a)}%;width:${L.diff(b, a) * w}%"></div>` : '';
  const dot = i => `${L.late(i, now) ? bar(i.due, now, `lateline pr${i.priority}`) : ''}<button type="button" class="dot pr${i.priority} ${i.done ? 'done' : ''}" style="left:${x(i.due)}%" data-act="edit" data-id="${i.taskId}" title="${esc(i.title)}: ${short(i.due)}${i.time ? ' ' + clock(i.time) : ''}">${i.priority}</button>`;
  const line = i => {
    const t = findTask(state, i.taskId), first = i.sub ? i.due : t.subtasks.reduce((m, s) => s.due < m ? s.due : m, i.due);
    const inner = i.sub ? bar(i.due, t.due, `span pr${i.priority}`) : bar(first, i.due, `span pr${i.priority}`) + of(t).filter(k => k.sub).map(k => `<i class="tick pr${k.priority}" style="left:${x(k.due)}%"></i>`).join('');
    return `<div class="tlrow ${i.sub ? 'kid' : ''}"><div class="tlname ${i.done ? 'done' : ''}">${check(i)}<button type="button" class="t" data-act="edit" data-id="${i.taskId}">${esc(i.title)}</button><span class="due muted" style="margin-left:auto;font-size:12.5px;white-space:nowrap">${md(i.due)}</span></div><div class="track" style="--w:${w}%">${inside(now) ? `<div class="today" style="left:${L.diff(now, from) * w}%;width:${w}%"></div>` : ''}${inner}${dot(i)}</div></div>`;
  };
  const step = n <= 14 ? 1 : n <= 28 ? 2 : 7;
  return `<div class="bar"><h1>Task timeline</h1><span class="muted">${md(from)} – ${md(to)}</span><span class="grow"></span>
    <div class="tools"><button type="button" class="icon" data-act="tlMove" data-v="-1" aria-label="Earlier">‹</button><button type="button" class="btn" data-act="tlToday">Today</button><button type="button" class="icon" data-act="tlMove" data-v="1" aria-label="Later">›</button>
    ${seg('tlDays', [[14, '2 weeks'], [28, '4 weeks'], [84, '12 weeks']], n)}<label class="toggle"><input type="checkbox" data-ui="tlDone" ${ui.tlDone ? 'checked' : ''}>Completed</label><button type="button" class="btn main" data-act="newTask">New task</button></div></div>
    <div class="scroll" data-keep="tl">${shown.length ? `<div class="tl"><div class="tlrow top"><div class="tlname"><span class="muted">Task</span></div><div class="track" style="--w:${w}%;background:none">${[...Array(n).keys()].filter(k => k % step === 0).map(k => { const d = L.add(from, k); return `<span class="d ${d === now ? 'on' : ''}" style="left:${k * w}%;${step === 1 ? `width:${w}%` : 'padding-left:3px;text-align:left'}">${step === 7 ? md(d) : `${fmt(d, { weekday: 'narrow' })}<br>${+d.slice(8)}`}</span>`; }).join('')}</div></div>${shown.map(t => of(t).sort((a, b) => a.sub - b.sub || a.due.localeCompare(b.due)).filter(i => ui.tlDone || !i.done).map(line).join('')).join('')}</div>` : `<p class="empty">${state.tasks.length ? 'No tasks in these dates.' : 'No tasks yet. Add one and it will show up here with its sub-tasks.'}</p>`}
    ${tasks.length > shown.length ? `<p class="muted" style="padding:12px 4px">${plural(tasks.length - shown.length, 'more task')} outside these dates.</p>` : ''}</div>`;
}

/* weekly checklist */
function weekly() {
  const c = L.checklist(state, ui.range, today()), total = c.overdue.length + c.open.length + c.done.length, r = ui.range;
  const now = r.mode === 'weeks' ? 'w' + r.n : 'd';
  return `<div class="bar"><h1>${now === 'w1' ? 'This week' : r.mode === 'weeks' ? `Next ${r.n} weeks` : `Next ${plural(r.n, 'day')}`}</h1><span class="muted">${short(c.from)} – ${short(c.to)}</span><span class="grow"></span>
    ${seg('range', [['w1', 'This week'], ['w2', '2 weeks'], ['w3', '3 weeks'], ['d', 'Other']], now)}${now === 'd' ? `<label class="toggle"><input type="number" id="days" min="1" max="365" value="${ui.days}" aria-label="Number of days">days</label>` : ''}<button type="button" class="btn main" data-act="newTask">New task</button></div>
    ${ui.brief ? `<div class="banner"><span class="grow">Here’s your week: ${plural(c.overdue.length + c.open.length, 'open task')}${c.overdue.length ? `, ${c.overdue.length} overdue` : ''}, and ${plural(c.appts.length, 'one-time appointment')}.</span><button type="button" class="link" style="color:inherit" data-act="briefOk">Got it</button></div>` : ''}
    <div class="scroll" data-keep="week"><div class="sheet">
    ${total ? `<div class="muted">${c.done.length} of ${total} done<div class="progress"><i style="width:${c.done.length / total * 100}%"></i></div></div>` : ''}
    ${c.overdue.length ? `<section class="group overdue"><header><h2>Overdue</h2><span class="muted">Stays here until it’s done or you give it a new date</span></header><div class="rows">${c.overdue.map(i => row(i) + fixRow(i)).join('')}</div></section>` : ''}
    ${[1, 2, 3].map(p => { const l = c.open.filter(i => i.priority === p); return l.length ? `<section class="group"><header>${badge(p)}<h2>${['', 'High', 'Medium', 'Low'][p]} priority</h2></header><div class="rows">${l.map(i => row(i)).join('')}</div></section>` : ''; }).join('')}
    ${!c.open.length && !c.overdue.length ? `<p class="empty">${c.done.length ? 'Everything here is done.' : 'No tasks due in these dates.'}</p>` : ''}
    <section class="group"><header><h2>One-time appointments</h2></header>${c.appts.length ? `<div class="rows">${c.appts.map(a => { const k = linked(state, a.id).filter(t => !t.done).length; return `<div class="item"><div class="grow"><button type="button" class="name" data-act="editAppt" data-id="${a.id}" data-occ="${a.date}">${esc(a.title)}</button>${a.location || k ? `<small>${esc([a.location, k ? `${plural(k, 'open task')}` : ''].filter(Boolean).join(' · '))}</small>` : ''}</div><span class="due">${near(a.date)}${a.start ? `, ${clock(a.start)}` : ''}</span></div>`; }).join('')}</div>` : '<p class="muted" style="padding:0 4px">None coming up in these dates.</p>'}</section>
    ${c.done.length ? `<section class="group"><header><h2>Done</h2></header><div class="rows">${c.done.map(i => row(i)).join('')}</div></section>` : ''}</div></div>`;
}

/* tasks */
const typeOptions = v => `<option value="">No type</option>${state.types.map(t => `<option value="${t.id}" ${t.id === v ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}`;
const blankQuick = () => ({ title: '', due: today(), priority: 2, typeId: '' });
function tasksView() {
  const q = ui.qa ||= blankQuick();
  return `<div class="bar"><h1>Tasks</h1><span class="grow"></span><input type="search" id="tq" placeholder="Search tasks" value="${esc(ui.tq)}" aria-label="Search tasks">${seg('filter', [['open', 'Open'], ['done', 'Done'], ['all', 'All']], ui.filter)}</div>
    <div class="scroll" data-keep="tasks"><div class="sheet"><form class="quick" id="quick"><input type="text" id="qa-title" data-qa="title" value="${esc(q.title)}" placeholder="Add a task" aria-label="Task name" autocomplete="off"><input type="date" id="qa-due" data-qa="due" value="${q.due}" aria-label="Due date">${seg('qaPrio', [1, 2, 3].map(p => [p, p, 'pr' + p]), q.priority, 'prio')}<select id="qa-type" data-qa="typeId" aria-label="Task type">${typeOptions(q.typeId)}</select><button class="btn main">Add</button><button type="button" class="btn" data-act="quickMore">Sub-tasks and details</button></form><div id="tasklist">${taskList()}</div></div></div>`;
}
function taskList() {
  const all = L.items(state), q = ui.tq.trim();
  const list = state.tasks.filter(t => (ui.filter === 'all' || !!t.done === (ui.filter === 'done') || (ui.filter === 'done' && t.subtasks.some(s => s.done))) && (!q || L.match(t.title, q) || t.subtasks.some(s => L.match(s.title, q))))
    .sort((a, b) => a.due.localeCompare(b.due) || a.priority - b.priority);
  const more = {}, now = today(), shown = list.filter(t => !t.planId || t.done || t.due < now || ui.filter === 'done' || !(more[t.planId] = (more[t.planId] ?? -1) + 1));
  if (!list.length) return `<p class="empty">${q ? 'No tasks with that name.' : ui.filter === 'done' ? 'Nothing finished yet.' : 'No open tasks. Add one above.'}</p>`;
  return shown.map(t => { const l = all.filter(i => i.taskId === t.id); return `<div class="rows" style="margin-top:20px">${row(l[0])}${l.slice(1).sort((a, b) => a.due.localeCompare(b.due)).map(i => row(i, { child: true, noParent: true })).join('')}${more[t.planId] && !t.done && t.due >= now ? `<div class="item child muted">Also on ${plural(more[t.planId], 'later date')}</div>` : ''}</div>`; }).join('');
}

/* types */
const missing = ty => state.tasks.filter(t => t.typeId === ty.id && !t.done && ty.subtasks.some(s => !t.subtasks.some(k => k.title === s.title)));
const remindText = n => n == null ? 'no reminder' : n === 0 ? 'remind on the day' : `remind ${plural(n, 'day')} before`;
const typesView = () => `<div class="bar"><h1>Task types</h1><span class="grow"></span><button type="button" class="btn main" data-act="newType">New type</button></div><div class="scroll"><p class="muted" style="margin-bottom:14px;max-width:65ch">Pick a type when you add a task or an appointment and its standard sub-tasks and reminders are filled in for you. You can change or remove any of them before saving.</p>${state.types.length ? `<div class="types">${state.types.map(t => { const m = missing(t).length; return `<section class="type"><div class="line">${badge(t.priority)}<h2>${esc(t.name)}</h2></div><p class="muted">${remindText(t.remindDays).replace(/^./, c => c.toUpperCase())}. Used by ${plural(state.tasks.filter(k => k.typeId === t.id).length, 'task')} and ${plural(state.appointments.filter(k => k.typeId === t.id).length, 'appointment')}.</p><ul>${t.subtasks.map(s => `<li>${badge(s.priority || t.priority)}<span>${esc(s.title)}</span><span>${s.daysBefore ? `${plural(s.daysBefore, 'day')} ${s.phase || 'before'}` : 'same day'}</span></li>`).join('')}</ul><footer><button type="button" class="btn small" data-act="editType" data-id="${t.id}">Edit</button>${m ? `<button type="button" class="btn small" data-act="fillType" data-id="${t.id}">Add missing sub-tasks to ${plural(m, 'open task')}</button>` : ''}</footer></section>`; }).join('')}</div>` : '<p class="empty">No types yet.</p>'}</div>`;

const DRAW = {
  calendar: () => `<div class="bar"><h1 style="min-width:190px">${calTitle()}</h1><button type="button" class="icon" data-act="calMove" data-v="-1" aria-label="Previous">‹</button><button type="button" class="btn" data-act="calToday">Today</button><button type="button" class="icon" data-act="calMove" data-v="1" aria-label="Next">›</button>${seg('cal', [['month', 'Month'], ['week', 'Week'], ['day', 'Day']], ui.cal)}<span class="grow"></span>
    <div class="tools"><label class="toggle"><input type="checkbox" data-ui="appts" ${ui.appts ? 'checked' : ''}>Appointments</label><label class="toggle"><input type="checkbox" data-ui="tasks" ${ui.tasks ? 'checked' : ''}>Tasks</label>
    <input type="search" id="q" placeholder="${ui.tasks && !ui.appts ? 'Search tasks' : ui.appts && !ui.tasks ? 'Search appointments' : 'Search the calendar'}" value="${esc(ui.q)}" aria-label="Search the calendar">${addBtn}</div></div><div class="cal" id="calbody">${calBody()}</div>`,
  timeline, week: weekly, tasks: tasksView, types: typesView,
};

/* ---------- editor ---------- */
let ed = null; // {kind, d, isNew, start, ...}
const dirty = () => ed && JSON.stringify(ed.d) !== ed.start;
function openEditor(e) { ed = e; ed.start = JSON.stringify(e.d); drawEditor(); if (!$('#editor').open) $('#editor').showModal(); const f = $('#editor [autofocus]'); if (f && e.isNew) f.focus(); }
function closeEditor() { const back = ed && ed.back; ed = null; $('#editor').close(); if (back && findAppt(state, back.id)) editAppt(back.id, back.occ); }
async function tryClose() { if (dirty() && !(await ask('Discard your changes?', 'What you’ve typed here hasn’t been saved.', [['Keep editing', null], ['Discard', 'y', 'main']]))) return; closeEditor(); }

const newTaskDraft = o => ({ id: uid(), title: '', notes: '', priority: 2, due: today(), time: '', remindDays: state.settings.defaultRemind ?? 1, typeId: '', apptId: null, occDate: null, phase: null, done: false, doneAt: '', subtasks: [], ...o });
const newSub = due => ({ id: uid(), title: '', priority: null, due, time: '', remindDays: state.settings.defaultRemind ?? 1, done: false, doneAt: '' });
function newItem(kind, o = {}) {
  if (kind === 'task') return openEditor({ kind, isNew: true, swap: o.swap !== false, back: o.back, carry: o.carry, d: newTaskDraft({ due: o.date || today(), time: o.time || '', ...o.task }) });
  const start = o.time || '09:00';
  openEditor({ kind: 'appt', isNew: true, swap: true, scope: 'series', d: { id: uid(), title: '', date: o.date || today(), start, end: L.clock(Math.min(1439, L.mins(start) + 60)), location: '', notes: '', typeId: '', drafts: [], recur: { freq: 'none', interval: 1, days: [], until: '' }, exceptions: [] } });
}
function editTask(id, back) { const t = findTask(state, id); if (t) openEditor({ kind: 'task', isNew: false, back, d: clone(t) }); }
function editAppt(id, occ) {
  const a = findAppt(state, id); if (!a) return;
  const rep = L.repeats(a), d = clone(a); d.recur = { interval: 1, days: [], until: '', ...d.recur }; d.typeId ||= ''; d.drafts = [];
  if (rep) d.date = occ;
  openEditor({ kind: 'appt', isNew: false, occ: rep ? occ : a.date, rep, seriesDate: a.date, scope: rep ? 'one' : 'series', d });
}
function applyType(keepDates) {
  const ty = state.types.find(t => t.id === ed.d.typeId); if (!ty) return;
  const d = ed.d, have = new Set(d.subtasks.map(s => s.title));
  const add = L.fromType(ty, okDay(d.due) ? d.due : today(), today(), uid).filter(s => !have.has(s.title));
  d.subtasks = d.subtasks.filter(s => s.title.trim()).concat(add);
  if (ed.isNew) d.priority = ty.priority;
  d.remindDays = ty.remindDays;
  ed.applied = { n: add.length, name: ty.name, ids: add.map(s => s.id) };
}
function tagAppt() {
  const d = ed.d, ty = state.types.find(t => t.id === d.typeId), old = findAppt(state, d.id);
  d.drafts = d.drafts.filter(x => !x.auto);
  if (ty && !(old && old.typeId === ty.id)) d.drafts.push(...L.apptDrafts(ty, uid));
}
const swapBar = () => ed.isNew && ed.swap ? seg('swap', [['appt', 'Appointment'], ['task', 'Task']], ed.kind) : '';
const remindField = (d, p) => `<label class="line"><input type="checkbox" data-act="remindOn" ${d.remindDays != null ? 'checked' : ''}>Remind me</label>${d.remindDays != null ? `<input type="number" min="0" max="365" data-p="${p}remindDays" data-k="num" value="${d.remindDays}" aria-label="Days before"> <span>days before it’s due, at 8 am</span>` : ''}`;
const prioSelect = (p, v, main) => `<select class="pr${v || main}" data-p="${p}" data-k="prio" aria-label="Priority"><option value="" ${v ? '' : 'selected'}>Same (${main})</option>${[1, 2, 3].map(n => `<option ${v === n ? 'selected' : ''}>${n}</option>`).join('')}</select>`;

function drawEditor(focus) {
  const box = $('#editor'), scroll = box.querySelector('.edbody')?.scrollTop || 0, d = ed.d;
  box.innerHTML = `<form class="ed" id="edform" novalidate><div class="edbody">${{ task: taskForm, appt: apptForm, type: typeForm, settings: settingsForm }[ed.kind](d)}<p class="error" id="err" role="alert" hidden></p></div>
    <div class="edfoot">${!ed.isNew && ed.kind !== 'settings' ? `<button type="button" class="btn danger" data-act="remove">Delete</button>` : ''}${ed.kind === 'task' && d.subtasks.some(s => s.title.trim()) ? '<button type="button" class="btn" data-act="saveAsType">Save sub-tasks as a type</button>' : ''}<span class="grow"></span><button type="button" class="btn" data-act="cancel">Cancel</button><button class="btn main">Save</button></div></form>`;
  box.querySelector('.edbody').scrollTop = scroll;
  if (focus) box.querySelector(focus)?.focus();
}
function taskForm(d) {
  const a = d.apptId && findAppt(state, d.apptId), ty = state.types.find(t => t.id === d.typeId);
  const lateNow = !ed.isNew && L.late(d, today());
  return `${swapBar()}<div class="line" style="flex-wrap:nowrap">${ed.isNew ? '' : `<button type="button" class="check pr${d.priority}" role="checkbox" aria-checked="${!!d.done}" aria-label="Done" data-act="draftDone"></button>`}<input class="title" data-p="title" value="${esc(d.title)}" placeholder="Task name" aria-label="Task name" autofocus autocomplete="off"></div>
    ${a ? `<div class="note"><span class="grow">For ${esc(a.title)}, ${short(d.occDate || a.date)}</span>${seg('phase', [['before', 'Prepare before'], ['after', 'Follow up after']], d.phase || 'before')}<button type="button" class="link" data-act="unlink">Unlink</button>${L.repeats(a) && ed.isNew ? `<span class="line" style="flex-basis:100%">Add to ${seg('carry', [[1, 'This and later dates'], [0, 'Only this date']], ed.carry ? 1 : 0)}</span>` : ''}</div>` : ''}
    ${lateNow ? '<div class="note"><span>This is overdue. Change the due date below, or leave it and it stays at the top of your list.</span></div>' : ''}
    <div class="fields"><label class="f"><span>Due</span><input type="date" data-p="due" value="${d.due}"></label><label class="f"><span>Time (optional)</span><input type="time" data-p="time" value="${d.time || ''}"></label><div class="f"><span>Priority</span>${seg('draftPrio', [1, 2, 3].map(p => [p, p, 'pr' + p]), d.priority, 'prio')}</div><label class="f"><span>Type</span><select data-p="typeId" data-k="type">${typeOptions(d.typeId)}</select></label></div>
    ${ed.applied ? `<div class="note"><span class="grow">Added ${plural(ed.applied.n, 'sub-task')} and the reminder from ${esc(ed.applied.name)}.</span>${ed.applied.n ? '<button type="button" class="link" data-act="unapply">Remove those sub-tasks</button>' : ''}</div>` : ty && ty.subtasks.some(k => !d.subtasks.some(s => s.title === k.title)) ? `<div class="note"><span class="grow">${esc(ty.name)} has ${plural(ty.subtasks.length, 'standard sub-task')}.</span><button type="button" class="link" data-act="apply">Add sub-tasks and reminder</button></div>` : ''}
    <div class="line">${remindField(d, '')}</div>
    <div class="subs"><h2>Sub-tasks</h2>${d.subtasks.length ? `<div class="subrow h"><span></span><span>Name</span><span>Due</span><span>Time</span><span>Priority</span><span>Remind (days)</span><span></span></div>` : ''}${d.subtasks.map((s, k) => `<div class="subrow"><button type="button" class="check sub pr${s.priority || d.priority}" role="checkbox" aria-checked="${!!s.done}" aria-label="Done" data-act="draftSubDone" data-k="${k}"></button><input id="sub-${k}" data-p="subtasks.${k}.title" value="${esc(s.title)}" placeholder="Sub-task" aria-label="Sub-task name" autocomplete="off"><input type="date" id="subdue-${k}" data-p="subtasks.${k}.due" value="${s.due}" aria-label="Due"><input type="time" data-p="subtasks.${k}.time" value="${s.time || ''}" aria-label="Time">${prioSelect(`subtasks.${k}.priority`, s.priority, d.priority)}<input type="number" min="0" max="365" data-p="subtasks.${k}.remindDays" data-k="num" value="${s.remindDays ?? ''}" placeholder="None" aria-label="Remind, days before"><button type="button" class="icon" data-act="delSub" data-k="${k}" aria-label="Remove sub-task">×</button></div>`).join('')}<div><button type="button" class="btn small" data-act="addSub">Add sub-task</button></div></div>
    <label class="f"><span>Notes</span><textarea data-p="notes">${esc(d.notes)}</textarea></label>`;
}
const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']];
function recurForm(d) {
  const r = d.recur, day = okDay(d.date) ? d.date : today(), nth = Math.ceil(+day.slice(8) / 7), unit = { daily: 'day', weekly: 'week', monthly: 'month', monthlyWeekday: 'month', yearly: 'year' }[r.freq];
  return `<div class="line"><label class="line">Repeats <select data-p="recur.freq" data-k="freq">${[['none', 'Never'], ['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', `Monthly on day ${+day.slice(8)}`], ['monthlyWeekday', `Monthly on the ${['', 'first', 'second', 'third', 'fourth', 'last'][nth]} ${fmt(day, { weekday: 'long' })}`], ['yearly', `Yearly on ${md(day)}`]].map(([v, l]) => `<option value="${v}" ${r.freq === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    ${unit ? `<label class="line">every <input type="number" min="1" max="99" data-p="recur.interval" data-k="num" value="${r.interval || 1}"> ${unit}(s)</label><label class="line">until <input type="date" data-p="recur.until" value="${r.until || ''}" aria-label="Repeat until (optional)"></label>` : ''}</div>
    ${r.freq === 'weekly' ? `<div class="line" style="margin-top:8px">${DAYS.map(([v, l]) => `<button type="button" class="btn small ${r.days.includes(v) ? 'main' : ''}" data-act="day" data-v="${v}" aria-pressed="${r.days.includes(v)}">${l}</button>`).join('')}</div>` : ''}`;
}
function apptForm(d) {
  const all = !d.start, tasks = ed.isNew ? [] : linked(state, d.id, ed.occ), every = ed.scope === 'series' && L.repeats(d);
  const list = (ph, label, btn) => { const l = tasks.filter(t => (t.phase || 'before') === ph); return `<div class="subs"><h2>${label}${ed.rep && l.length ? ` <span class="muted">${short(ed.occ)}</span>` : ''}</h2>${l.length ? `<div class="rows">${l.map(t => { const is = L.items({ tasks: [t] }); return is.map((i, k) => `<div class="item ${k ? 'child' : ''} ${i.done ? 'done' : ''}">${check(i)}${badge(i.priority)}<div class="grow"><button type="button" class="name" data-act="apptTask" data-id="${t.id}">${esc(i.title)}</button></div><span class="due ${L.late(i, today()) ? 'bad' : ''}">${dueText(i)}</span></div>`).join(''); }).join('')}</div>` : ''}${d.drafts.map((x, i) => x.phase === ph ? draftForm(x, i, d.title, every) : '').join('')}<div><button type="button" class="btn small" data-act="addPrep" data-v="${ph}">${btn}</button></div></div>`; };
  return `${swapBar()}${ed.rep ? `<div class="line">${seg('scope', [['one', `Only ${short(ed.occ)}`], ['series', 'Every time']], ed.scope)}</div>` : ''}<input class="title" data-p="title" value="${esc(d.title)}" placeholder="Appointment name" aria-label="Appointment name" autofocus autocomplete="off">
    <div class="fields" style="align-items:flex-end"><label class="f"><span>${ed.rep && ed.scope === 'series' ? 'First date' : 'Date'}</span><input type="date" data-p="date" value="${d.date}"></label>${all ? '' : `<label class="f"><span>Starts</span><input type="time" data-p="start" value="${d.start}"></label><label class="f"><span>Ends</span><input type="time" data-p="end" value="${d.end || ''}"></label>`}<label class="toggle" style="padding:8px 0"><input type="checkbox" data-act="allDay" ${all ? 'checked' : ''}>All day</label><label class="f"><span>Type</span><select data-p="typeId" data-k="apptType">${typeOptions(d.typeId)}</select></label></div>
    ${ed.scope === 'series' ? `<div id="recur">${recurForm(d)}</div>` : ''}
    <label class="f"><span>Place or link</span><input data-p="location" value="${esc(d.location)}" autocomplete="off"></label>
    ${list('before', 'Prepare before', 'Add prep task')}${list('after', 'Follow up after', 'Add follow-up task')}
    <label class="f"><span>Notes</span><textarea data-p="notes">${esc(d.notes)}</textarea></label>`;
}
const dayCell = (p, v, ph) => `<input type="number" min="0" max="365" data-p="${p}" data-k="num" value="${v ?? 0}" aria-label="Days ${ph}">`;
const subHead = (first, ph) => `<div class="subrow ty h"><span>${first}</span><span>Days ${ph}</span><span>Priority</span><span>Remind (days)</span><span></span></div>`;
const remindCell = (p, v) => `<input type="number" min="0" max="365" data-p="${p}remindDays" data-k="num" value="${v ?? ''}" placeholder="None" aria-label="Remind, days before it’s due">`;
// A pre or post task that is saved together with its appointment.
const draftForm = (x, i, title, every) => `<div class="draft">${subHead('Task and its sub-tasks', x.phase)}<div class="subrow ty"><input id="draft-${i}" data-p="drafts.${i}.title" value="${esc(x.title)}" placeholder="${esc(L.prepTitle(x.phase, title.trim() || 'this appointment'))}" aria-label="Task name" autocomplete="off">${dayCell(`drafts.${i}.n`, x.n, x.phase)}<select class="pr${x.priority}" data-p="drafts.${i}.priority" data-k="prio" aria-label="Priority">${[1, 2, 3].map(n => `<option ${x.priority === n ? 'selected' : ''}>${n}</option>`).join('')}</select>${remindCell(`drafts.${i}.`, x.remindDays)}<button type="button" class="icon" data-act="delDraft" data-i="${i}" aria-label="Remove task">×</button></div>
  ${x.subtasks.map((s, k) => `<div class="subrow ty kid"><input id="draft-${i}-${k}" data-p="drafts.${i}.subtasks.${k}.title" value="${esc(s.title)}" placeholder="Sub-task" aria-label="Sub-task name" autocomplete="off">${dayCell(`drafts.${i}.subtasks.${k}.n`, s.n, x.phase)}${prioSelect(`drafts.${i}.subtasks.${k}.priority`, s.priority, x.priority)}${remindCell(`drafts.${i}.subtasks.${k}.`, s.remindDays)}<button type="button" class="icon" data-act="delDraft" data-i="${i}" data-k="${k}" aria-label="Remove sub-task">×</button></div>`).join('')}
  <div class="line"><button type="button" class="btn small" data-act="addDraftSub" data-i="${i}">Add sub-task</button>${every ? '<span class="muted">Added to every date in the series.</span>' : ''}</div></div>`;
const typeForm = d => `<input class="title" data-p="name" value="${esc(d.name)}" placeholder="Type name, such as Report" aria-label="Type name" autofocus autocomplete="off"><div class="fields"><div class="f"><span>Usual priority</span>${seg('draftPrio', [1, 2, 3].map(p => [p, p, 'pr' + p]), d.priority, 'prio')}</div></div><div class="line">${remindField(d, '')}</div>
  ${['before', 'after'].map(ph => `<div class="subs"><h2>${ph === 'before' ? 'Steps before' : 'Steps after'}</h2><p class="muted">${ph === 'before' ? 'Counted back from the task’s due date or the appointment.' : 'Follow-up steps, counted from the task’s due date or the appointment.'}</p>${d.subtasks.some(s => (s.phase || 'before') === ph) ? subHead('Name', ph) : ''}${d.subtasks.map((s, k) => (s.phase || 'before') !== ph ? '' : `<div class="subrow ty"><input id="sub-${k}" data-p="subtasks.${k}.title" value="${esc(s.title)}" placeholder="Sub-task" aria-label="Sub-task name" autocomplete="off"><input type="number" min="0" max="365" data-p="subtasks.${k}.daysBefore" data-k="num" value="${s.daysBefore ?? 0}" aria-label="Days ${ph}">${prioSelect(`subtasks.${k}.priority`, s.priority, d.priority)}<input type="number" min="0" max="365" data-p="subtasks.${k}.remindDays" data-k="num" value="${s.remindDays ?? ''}" placeholder="None" aria-label="Remind, days before"><button type="button" class="icon" data-act="delSub" data-k="${k}" aria-label="Remove">×</button></div>`).join('')}<div><button type="button" class="btn small" data-act="addSub" data-v="${ph}">Add step ${ph}</button></div></div>`).join('')}`;
const settingsForm = d => `<h1>Settings</h1><label class="line">Remind me <input type="number" min="0" max="365" data-p="defaultRemind" data-k="num" value="${d.defaultRemind ?? ''}" placeholder="None"> days before, on new tasks</label><label class="line"><input type="checkbox" data-p="openMonday" data-k="bool" ${d.openMonday !== false ? 'checked' : ''}>Open the weekly list on Mondays at 8 am</label><div class="line"><button type="button" class="btn" data-act="testNote">Send a test notification</button><button type="button" class="btn" data-act="backup">Download a copy of my data</button></div>`;

function fail(msg) { const e = $('#err'); e.textContent = msg; e.hidden = false; e.scrollIntoView({ block: 'nearest' }); return null; }
const wholeDays = n => n == null || (Number.isInteger(n) && n >= 0 && n <= 365);
const essence = t => JSON.stringify([t, ...t.subtasks].map(x => [x.title, x.notes || '', x.priority, x.due, x.time || '', x.remindDays, x.typeId || '', x.phase || '']));
async function saveTask() {
  const d = clone(ed.d), isNew = ed.isNew; d.title = d.title.trim(); d.subtasks = d.subtasks.filter(s => s.title.trim());
  if (!d.title) return fail('Give the task a name.');
  if (!okDay(d.due)) return fail('Pick a due date.');
  if (!wholeDays(d.remindDays)) return fail('Reminder days need to be a whole number from 0 to 365.');
  for (const s of d.subtasks) { s.title = s.title.trim(); if (!okDay(s.due)) return fail(`Pick a due date for “${s.title}”.`); if (!wholeDays(s.remindDays)) return fail(`Reminder days for “${s.title}” need to be a whole number from 0 to 365.`); if (s.auto && d.occDate) s.off = (d.off ?? L.diff(d.due, d.occDate)) - s.daysBefore; delete s.auto; delete s.daysBefore; }
  const old = findTask(state, d.id), was = new Map((old ? [old, ...old.subtasks] : []).map(x => [x.id, x]));
  const a = d.apptId && findAppt(state, d.apptId), day = today();
  let carry = isNew && ed.carry && a && L.repeats(a);
  if (!isNew && old && a && L.repeats(a) && d.occDate && essence(old) !== essence(d)) {
    const pick = await ask('Change later dates too?', `“${a.title}” repeats. Dates you’ve already checked off or changed separately stay as they are.`, [['Cancel', null], [`Only ${short(d.occDate)}`, 'one'], ['This and later dates', 'all', 'main']]);
    if (!pick) return;
    carry = pick === 'all'; if (!carry) d.own = true;
  }
  const cut = old && old.planId && !d.apptId; if (cut) { delete d.planId; delete d.own; }
  mutate(s => {
    const was = findTask(s, d.id), t = clone(d);
    if (cut && was) L.skip(s, was);
    const k = s.tasks.findIndex(t => t.id === d.id); if (k < 0) s.tasks.push(t); else s.tasks[k] = t;
    if (carry) L.carry(s, t, day);
  });
  const wonMain = d.done && !(was.get(d.id) || {}).done, wonSub = d.subtasks.find(s => s.done && !(was.get(s.id) || {}).done);
  const subsMoved = d.subtasks.some(s => was.has(s.id) && was.get(s.id).due !== s.due);
  closeEditor();
  if (wonMain || wonSub) cheer(wonMain, { left: innerWidth / 2, top: innerHeight / 2, width: 0, height: 0 }, wonMain ? d.title : wonSub.title);
  if (!isNew && old && !subsMoved) shiftOffer([{ ...d, subtasks: d.subtasks.filter(s => was.has(s.id)) }], L.diff(d.due, old.due));
  return d.id;
}
function storeAppt() {
  // Saves without closing, so prep tasks can be added straight away.
  const d = clone(ed.d); d.title = d.title.trim();
  if (!d.title) return fail('Give the appointment a name.');
  if (!okDay(d.date)) return fail('Pick a date.');
  if (d.start && !d.end) d.end = L.clock(Math.min(1439, L.mins(d.start) + 60));
  if (d.start && d.end <= d.start) return fail('The end time needs to be after the start time.');
  if (!d.start) d.end = '';
  if (!d.drafts.every(x => [x, ...x.subtasks].every(k => k.n != null && wholeDays(k.n) && wholeDays(k.remindDays)))) return fail('Days need to be whole numbers from 0 to 365.');
  const day = today(), drafts = d.drafts; delete d.drafts;
  const addOnce = (s, a, occ) => drafts.forEach(x => { const t = L.planTask(a, L.draftPlan(x, d.title, occ), occ, day); delete t.planId; s.tasks.push(t); });
  if (ed.scope === 'one') {
    const nid = uid(), { id, occ } = { id: d.id, occ: ed.occ }, was = findAppt(state, id), same = d.date === occ && ['title', 'start', 'end', 'location', 'notes'].every(k => (d[k] || '') === (was[k] || ''));
    if (same) { mutate(s => { const a = findAppt(s, id); if (a) addOnce(s, a, occ); }); return { id, occ, delta: 0 }; }
    mutate(s => { splitOff(s, id, occ, nid, o => Object.assign(o, { title: d.title, date: d.date, start: d.start, end: d.end, location: d.location, notes: d.notes, typeId: d.typeId })); const a = findAppt(s, nid); if (a) addOnce(s, a, d.date); });
    return { id: nid, occ: d.date, delta: L.diff(d.date, occ) };
  }
  if (L.repeats(d)) {
    if (!Number.isInteger(d.recur.interval) || d.recur.interval < 1) return fail('“Every” needs a whole number, 1 or more.');
    if (d.recur.until && d.recur.until < d.date) return fail('The “until” date is before the first date.');
    if (d.recur.freq === 'weekly' && !d.recur.days.length) return fail('Pick at least one day of the week.');
  }
  const old = findAppt(state, d.id), single = !L.repeats(d);
  mutate(s => {
    const k = s.appointments.findIndex(a => a.id === d.id), was = s.appointments[k], a = { ...clone(d), plan: was?.plan || [], skips: was?.skips || [], exceptions: was?.exceptions || [] };
    if (k < 0) s.appointments.push(a); else s.appointments[k] = a;
    L.resettle(s, a, was, day);
    if (single) addOnce(s, a, a.date); else a.plan.push(...drafts.map(x => L.draftPlan(x, d.title, d.date)));
  });
  const near = ed.occ || (d.date > day ? d.date : day);
  return { id: d.id, occ: single ? d.date : L.occurrences(d, near, L.add(near, 800))[0] || d.date, delta: old && single && !L.repeats(old) ? L.diff(d.date, old.date) : 0 };
}
function saveAppt() {
  if (!ed.isNew && !dirty()) return closeEditor();
  const r = storeAppt(); if (!r) return;
  closeEditor(); shiftOffer(linked(state, r.id, r.occ), r.delta, true);
}
const leaveAppt = () => !ed.isNew && !dirty() ? { id: ed.d.id, occ: ed.occ } : storeAppt();
function saveType() {
  const d = clone(ed.d); d.name = d.name.trim(); d.subtasks = d.subtasks.filter(s => s.title.trim()).map(s => ({ ...s, title: s.title.trim() }));
  if (!d.name) return fail('Give the type a name.');
  if (![d.remindDays, ...d.subtasks.flatMap(s => [s.remindDays, s.daysBefore])].every(wholeDays)) return fail('Days need to be whole numbers from 0 to 365.');
  mutate(s => { const k = s.types.findIndex(t => t.id === d.id); if (k < 0) s.types.push(clone(d)); else s.types[k] = clone(d); });
  closeEditor();
}
function saveSettings() { const d = clone(ed.d); if (!wholeDays(d.defaultRemind)) return fail('Reminder days need to be a whole number from 0 to 365.'); mutate(s => { s.settings = d; }); closeEditor(); }

async function removeCurrent() {
  const { kind, d, scope, occ, rep } = ed;
  if (kind === 'task' && d.planId) {
    const pick = await ask('Delete it from later dates too?', 'This task comes with a repeating appointment. Dates you’ve already checked off or changed separately stay.', [['Cancel', null], [`Only ${short(d.occDate)}`, 'one'], ['This and later dates', 'all', 'main']]);
    if (!pick) return;
    closeEditor();
    return withUndo(`Deleted “${d.title}”${pick === 'all' ? ' from this and later dates' : ''}.`, s => { const t = findTask(s, d.id); if (t) (pick === 'all' ? L.dropPlan : L.skip)(s, t); });
  }
  if (kind === 'task') { closeEditor(); return withUndo(`Deleted “${d.title}”.`, s => { s.tasks = s.tasks.filter(t => t.id !== d.id); }); }
  if (kind === 'type') { closeEditor(); return withUndo(`Deleted the type “${d.name}”. Tasks keep their sub-tasks.`, s => { s.types = s.types.filter(t => t.id !== d.id); s.tasks.forEach(t => { if (t.typeId === d.id) t.typeId = ''; }); s.appointments.forEach(a => { if (a.typeId === d.id) a.typeId = ''; }); }); }
  const one = rep && scope === 'one', n = linked(state, d.id, one ? occ : null).length;
  let tasks = 'drop';
  if (n) { tasks = await ask(`Delete its ${plural(n, 'task')} too?`, `“${d.title}” has work attached to it.`, [['Cancel', null], ['Keep the tasks', 'keep'], ['Delete both', 'drop', 'main']]); if (!tasks) return; }
  closeEditor();
  withUndo(one ? `Deleted “${d.title}” on ${short(occ)}. The rest stay.` : `Deleted “${d.title}”.`, s => {
    const hit = new Set(linked(s, d.id, one ? occ : null).map(t => t.id));
    s.tasks = tasks === 'drop' ? s.tasks.filter(t => !hit.has(t.id)) : s.tasks.map(t => hit.has(t.id) ? { ...t, apptId: null, occDate: null, phase: null, planId: undefined, own: undefined } : t);
    if (one) { const a = findAppt(s, d.id); if (a) a.exceptions = [...(a.exceptions || []), occ]; } else s.appointments = s.appointments.filter(a => a.id !== d.id);
  });
}

/* ---------- clicks ---------- */
const move = (dir) => { ui.cursor = ui.cal === 'month' ? L.addMonths(ui.cursor.slice(0, 8) + '01', dir) : L.add(ui.cursor, dir * (ui.cal === 'week' ? 7 : 1)); };
const ACT = {
  view: e => { ui.view = e.dataset.v; render(); }, toggle: async e => { await toggle(e.dataset.id, e); if (ed && ed.kind === 'appt') drawEditor(); },
  edit: e => { $('#bell').hidePopover(); editTask(e.dataset.id); }, editAppt: e => editAppt(e.dataset.id, e.dataset.occ),
  dismiss: e => { const k = e.dataset.k; mutate(s => { (s.dismissed ||= {})[k] = true; }); },
  new: () => newItem('appt', { date: ui.cal === 'month' ? today() : ui.cursor }), newTask: () => newItem('task', { swap: false }),
  newAt: (e, ev) => { let time; if (e.dataset.timed) time = L.clock(Math.min(1410, Math.floor((ev.clientY - e.getBoundingClientRect().top) / 23) * 30)); newItem(!ui.appts && ui.tasks ? 'task' : 'appt', { date: e.dataset.d, time }); },
  cal: e => { ui.cal = e.dataset.v; render(); }, calMove: e => { move(+e.dataset.v); render(); }, calToday: () => { ui.cursor = today(); render(); },
  goDay: e => { ui.cursor = e.dataset.d; ui.cal = 'day'; render(); }, jump: e => { ui.cursor = e.dataset.d; render(); },
  tlDays: e => { ui.tlDays = +e.dataset.v; render(); }, tlMove: e => { ui.tlFrom = L.add(ui.tlFrom, e.dataset.v * (ui.tlDays / 2)); render(); }, tlToday: () => { ui.tlFrom = L.monday(today()); render(); },
  range: e => { const v = e.dataset.v; ui.range = v === 'd' ? { mode: 'days', n: ui.days } : { mode: 'weeks', n: +v[1] }; render(); }, briefOk: () => { ui.brief = false; render(); },
  redate: e => setDue(e.dataset.id, e.dataset.d), redatePick: e => { const v = document.getElementById('fix-' + e.dataset.id).value; if (okDay(v)) setDue(e.dataset.id, v); else toast('Pick a date first.'); },
  skip: e => { const { x } = findAny(state, e.dataset.id); if (x) withUndo(`Skipped “${x.title}”.`, s => { const { t, x } = findAny(s, e.dataset.id); if (!x) return; if (t === x) L.skip(s, t); else { t.subtasks = t.subtasks.filter(k => k !== x); t.own = true; } }); },
  carry: e => { ed.carry = e.dataset.v === '1'; drawEditor(); },
  delDraft: e => { const { i, k } = e.dataset; if (k === undefined) ed.d.drafts.splice(+i, 1); else ed.d.drafts[i].subtasks.splice(+k, 1); drawEditor(); },
  addDraftSub: e => { const x = ed.d.drafts[e.dataset.i]; x.subtasks.push({ id: uid(), title: '', n: x.n, priority: null, remindDays: state.settings.defaultRemind ?? 1 }); drawEditor(`#draft-${e.dataset.i}-${x.subtasks.length - 1}`); },
  filter: e => { ui.filter = e.dataset.v; render(); }, qaPrio: e => { ui.qa.priority = +e.dataset.v; render(); },
  quickMore: () => { const q = ui.qa; ui.qa = null; newItem('task', { swap: false, task: { title: q.title, due: okDay(q.due) ? q.due : today(), typeId: q.typeId } }); if (q.typeId) applyType(); ed.d.priority = q.priority; if (!ed.d.subtasks.length) ed.d.subtasks.push(newSub(ed.d.due)); drawEditor(q.title ? '#sub-0' : '.title'); },
  newType: () => openEditor({ kind: 'type', isNew: true, d: { id: uid(), name: '', priority: 2, remindDays: 1, subtasks: [{ title: '', daysBefore: 1, priority: null, remindDays: 1 }] } }),
  editType: e => { const t = state.types.find(t => t.id === e.dataset.id); if (t) openEditor({ kind: 'type', isNew: false, d: clone(t) }); },
  fillType: e => { const ty = state.types.find(t => t.id === e.dataset.id), adds = Object.fromEntries(missing(ty).map(t => [t.id, L.fromType(ty, t.due, today(), uid).filter(s => !t.subtasks.some(k => k.title === s.title)).map(({ auto, daysBefore, ...s }) => s)])); withUndo(`Added the missing sub-tasks to ${plural(Object.keys(adds).length, 'task')}.`, s => s.tasks.forEach(t => { if (adds[t.id]) t.subtasks.push(...clone(adds[t.id])); })); },
  settings: () => openEditor({ kind: 'settings', isNew: false, d: clone(state.settings) }),
  testNote: async () => { try { const r = await api('/api/test-notification', {}); toast(r.data.ok ? 'Sent. If nothing appeared, allow notifications for Script Editor in System Settings, under Notifications.' : 'The Mac refused the notification.', { ms: 9000 }); } catch { toast('Ataraxia isn’t running.'); } },
  backup: () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(state, null, 1)], { type: 'application/json' })); a.download = `ataraxia-${today()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); },
  // inside the editor
  cancel: tryClose, remove: removeCurrent,
  swap: e => { if (e.dataset.v === ed.kind) return; const d = ed.d, title = d.title, date = d.date || d.due, time = d.start ?? d.time; newItem(e.dataset.v, { date, time }); ed.d.title = title; drawEditor('.title'); },
  draftPrio: e => { ed.d.priority = +e.dataset.v; drawEditor(); }, phase: e => { ed.d.phase = e.dataset.v; drawEditor(); }, unlink: () => { Object.assign(ed.d, { apptId: null, occDate: null, phase: null }); drawEditor(); },
  draftDone: () => { const d = ed.d; d.done = !d.done; d.doneAt = d.done ? today() : ''; drawEditor(); }, draftSubDone: e => { const s = ed.d.subtasks[e.dataset.k]; s.done = !s.done; s.doneAt = s.done ? today() : ''; drawEditor(); },
  addSub: e => { const l = ed.d.subtasks; l.push(ed.kind === 'type' ? { title: '', phase: e.dataset.v, daysBefore: 1, priority: null, remindDays: 1 } : newSub(okDay(ed.d.due) ? ed.d.due : today())); drawEditor(`#sub-${l.length - 1}`); },
  delSub: e => { ed.d.subtasks.splice(+e.dataset.k, 1); drawEditor(); },
  apply: () => { applyType(); drawEditor(); }, unapply: () => { const ids = new Set(ed.applied.ids); ed.d.subtasks = ed.d.subtasks.filter(s => !ids.has(s.id)); ed.applied = null; drawEditor(); },
  remindOn: e => { ed.d.remindDays = e.checked ? state.settings.defaultRemind ?? 1 : null; drawEditor(); },
  allDay: e => { if (e.checked) { ed.d.start = ''; ed.d.end = ''; } else { ed.d.start = '09:00'; ed.d.end = '10:00'; } drawEditor(); },
  day: e => { const v = +e.dataset.v, r = ed.d.recur; r.days = r.days.includes(v) ? r.days.filter(x => x !== v) : [...r.days, v]; $('#recur').innerHTML = recurForm(ed.d); },
  scope: e => { if (ed.scope === e.dataset.v) return; const clean = !dirty(); ed.scope = e.dataset.v; ed.d.date = ed.scope === 'one' ? ed.occ : ed.seriesDate; if (clean) ed.start = JSON.stringify(ed.d); drawEditor(); },
  apptTask: e => { const id = e.dataset.id, r = leaveAppt(); if (r) editTask(id, r); },
  addPrep: e => {
    const ph = e.dataset.v;
    if (ed.isNew) { ed.d.drafts.push({ id: uid(), phase: ph, title: '', n: 1, priority: 2, remindDays: state.settings.defaultRemind ?? 1, subtasks: [] }); return drawEditor(`#draft-${ed.d.drafts.length - 1}`); }
    const carry = ed.scope === 'series', r = leaveAppt(); if (!r) return; const due = ph === 'after' ? L.add(r.occ, 1) : L.add(r.occ, -1); newItem('task', { swap: false, back: r, carry, task: { apptId: r.id, occDate: r.occ, phase: ph, due: due < today() ? today() : due } }); },
  saveAsType: () => {
    const d = clone(ed.d), name = d.title.trim() || 'New type', id = uid();
    const ty = { id, name, priority: d.priority, remindDays: d.remindDays, subtasks: d.subtasks.filter(s => s.title.trim()).map(s => ({ title: s.title.trim(), priority: s.priority, remindDays: s.remindDays, daysBefore: okDay(s.due) && okDay(d.due) ? Math.abs(L.diff(d.due, s.due)) : 0, phase: s.due > d.due ? 'after' : 'before' })) };
    mutate(s => { s.types.push(clone(ty)); }); ed.d.typeId = id; drawEditor(); toast(`Saved as the type “${name}”. Rename it under Task types.`);
  },
};
document.addEventListener('click', e => { const el = e.target.closest('[data-act]'); if (el && ACT[el.dataset.act]) ACT[el.dataset.act](el, e); });
document.addEventListener('submit', e => {
  e.preventDefault();
  if (e.target.id === 'edform') return ({ task: saveTask, appt: saveAppt, type: saveType, settings: saveSettings })[ed.kind]();
  if (e.target.id === 'quick') {
    const q = ui.qa, title = q.title.trim(); if (!title) return $('#qa-title').focus();
    if (!okDay(q.due)) return toast('Pick a due date.');
    const ty = state.types.find(t => t.id === q.typeId), d = newTaskDraft({ title, due: q.due, priority: q.priority, typeId: q.typeId });
    if (ty) { d.remindDays = ty.remindDays; d.subtasks = L.fromType(ty, q.due, today(), uid).map(({ auto, daysBefore, ...s }) => s); }
    ui.qa = blankQuick(); if (ui.filter === 'done') ui.filter = 'open';
    mutate(s => { s.tasks.push(clone(d)); }); $('#qa-title').focus();
    toast(`Added “${title}”, due ${near(d.due).replace(/^T/, 't')}${d.subtasks.length ? `, with ${plural(d.subtasks.length, 'sub-task')}` : ''}.`);
  }
});
document.addEventListener('input', e => {
  const el = e.target, p = el.dataset.p;
  if (el.id === 'q') { ui.q = el.value; $('#calbody').innerHTML = calBody(); }
  if (el.id === 'tq') { ui.tq = el.value; $('#tasklist').innerHTML = taskList(); }
  if (el.dataset.qa) { ui.qa[el.dataset.qa] = el.value; if (el.dataset.qa === 'typeId') { const t = state.types.find(t => t.id === el.value); if (t) { ui.qa.priority = t.priority; render(); } } }
  if (!p || !ed) return;
  const keys = p.split('.'), last = keys.pop(), o = keys.reduce((o, k) => o[k], ed.d), k = el.dataset.k, old = o[last];
  o[last] = k === 'num' ? (el.value === '' ? null : +el.value) : k === 'prio' ? (+el.value || null) : k === 'bool' ? el.checked : el.value;
  if (k === 'prio') { const x = keys[0] === 'drafts' ? ed.d.drafts[keys[1]] : ed.d; el.className = `pr${o[last] || x.priority}`; if (keys.length === 2 && keys[0] === 'drafts') drawEditor(`[data-p="${p}"]`); }
  if (k === 'apptType') { tagAppt(); drawEditor('[data-k=apptType]'); }
  if (k === 'type') { ed.applied = null; if (ed.isNew) applyType(); drawEditor('[data-k=type]'); }
  if (k === 'freq') { if (o[last] === 'weekly' && !ed.d.recur.days.length) ed.d.recur.days = [L.dow(okDay(ed.d.date) ? ed.d.date : today())]; ed.d.recur.interval ||= 1; if (ed.d.drafts.length) drawEditor('#recur select'); else { $('#recur').innerHTML = recurForm(ed.d); $('#recur select').focus(); } }
  if (last === 'due') delete o.off;
  if (last === 'due' && keys.length) delete o.auto; // a date you set yourself stops following the main task
  if (last === 'due' && !keys.length && okDay(el.value)) ed.d.subtasks.forEach((s, n) => { if (s.auto) { s.due = L.templateDue(el.value, s.daysBefore, today()); $('#subdue-' + n).value = s.due; } });
  if (last === 'date' && okDay(el.value)) { const r = ed.d.recur; if (okDay(old) && r.days.length === 1 && r.days[0] === L.dow(old)) r.days = [L.dow(el.value)]; if ($('#recur')) $('#recur').innerHTML = recurForm(ed.d); }
  if (last === 'start' && el.value && old && ed.d.end) { const len = L.mins(ed.d.end) - L.mins(old); if (len > 0) { ed.d.end = L.clock(Math.min(1439, L.mins(el.value) + len)); $('[data-p=end]').value = ed.d.end; } }
});
document.addEventListener('change', e => {
  const el = e.target;
  if (el.dataset.ui) { ui[el.dataset.ui] = el.checked; render(); }
  if (el.id === 'days') { const n = Math.min(365, Math.max(1, Math.round(+el.value) || 7)); ui.days = n; ui.range = { mode: 'days', n }; render(); }
});
$('#editor').addEventListener('cancel', e => { e.preventDefault(); tryClose(); });

/* drag to another day or time */
let drag = null;
document.addEventListener('dragstart', e => { const c = e.target.closest?.('[data-drag]'); if (c) { drag = c.dataset.drag.split('|'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', ''); } });
const clearOver = () => document.querySelectorAll('.over').forEach(x => x.classList.remove('over'));
document.addEventListener('dragover', e => { const c = drag && e.target.closest('[data-drop]'); if (c) { e.preventDefault(); if (!c.classList.contains('over')) { clearOver(); c.classList.add('over'); } } });
document.addEventListener('dragend', () => { drag = null; clearOver(); });
document.addEventListener('drop', e => {
  const c = drag && e.target.closest('[data-drop]'); if (!c) return;
  e.preventDefault(); clearOver();
  const [kind, id, from] = drag, d = c.dataset.drop; drag = null;
  const time = c.dataset.timed ? L.clock(Math.min(1410, Math.max(0, Math.floor((e.clientY - c.getBoundingClientRect().top) / 11.5) * 15))) : c.dataset.untimed ? '' : undefined;
  if (d === from && time === undefined) return;
  if (kind === 'item') setDue(id, d, time); else moveAppt(id, from, d, time);
});

/* ---------- messages, questions, celebration ---------- */
function raise(el) { if (el.matches(':popover-open')) el.hidePopover(); el.showPopover(); }
function toast(msg, { actions = [], ms = 5000, big, undo } = {}) {
  const t = document.createElement('div'); t.className = 'toast' + (big ? ' big' : ''); if (undo) t.dataset.undo = 1;
  t.append(Object.assign(document.createElement('span'), { textContent: msg }));
  for (const [label, fn] of actions) { const b = Object.assign(document.createElement('button'), { type: 'button', textContent: label }); b.onclick = () => { t.remove(); fn(); }; t.append(b); }
  const box = $('#toasts'); while (box.children.length > 2) box.firstChild.remove();
  box.append(t); raise(box);
  setTimeout(() => { t.remove(); if (!box.children.length && box.matches(':popover-open')) box.hidePopover(); }, ms);
}
const dropUndo = () => document.querySelectorAll('[data-undo]').forEach(t => t.remove()); // an old Undo would also undo newer work
function ask(title, text, buttons) {
  return new Promise(done => {
    const box = $('#ask'); let answer = null;
    box.innerHTML = `<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="acts">${buttons.map(([l, , c], k) => `<button type="button" class="btn ${c || ''}" data-n="${k}">${esc(l)}</button>`).join('')}</div>`;
    box.onclick = e => { const b = e.target.closest('[data-n]'); if (b) { answer = buttons[b.dataset.n][1]; box.close(); } };
    box.onclose = () => done(answer);
    box.showModal(); box.querySelector('.btn.main')?.focus();
  });
}
let bits = [], raf = 0;
function cheer(main, at, title) {
  const say = main ? ['Full steam ahead', 'That’s a big one finished', 'Task complete', 'Running like clockwork'] : ['Sub-task done', 'Another cog turns', 'Good progress'];
  turns += main ? 5 : 1; requestAnimationFrame(() => document.querySelector('#rail .brand')?.style.setProperty('--turn', `${turns * 72}deg`));
  toast(`${say[Math.floor(Math.random() * say.length)]}: ${title}`, { big: main, ms: main ? 4500 : 3000 });
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const cv = $('#confetti'), colors = ['#b98d43', '#e6c988', '#b5652b', '#8a5a2b', '#d9b56a', '#7d4a22'], cog = new Path2D(GEAR);
  cv.width = innerWidth; cv.height = innerHeight; raise(cv);
  const burst = (x, y, n, power) => { for (let k = 0; k < n; k++) { const a = Math.random() * Math.PI * 2, v = (.3 + Math.random() * .7) * power; bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - power * .5, r: Math.random() * 6, s: 9 + Math.random() * (main ? 20 : 9), c: colors[k % colors.length], life: 1 }); }
    for (let k = 0; k < n / 4; k++) bits.push({ steam: true, x: x + (Math.random() - .5) * 40, y, vx: (Math.random() - .5) * 2.5, vy: -1.5 - Math.random() * 3, s: 10 + Math.random() * 14, life: .8 + Math.random() * .3 }); };
  const x = at.left + at.width / 2, y = at.top + at.height / 2;
  burst(x, y, main ? 60 : 20, main ? 13 : 7);
  if (main) { burst(innerWidth * .2, innerHeight * .75, 45, 17); burst(innerWidth * .8, innerHeight * .75, 45, 17); }
  cancelAnimationFrame(raf);
  const g = cv.getContext('2d'); let last = performance.now();
  (function step(now) {
    const f = Math.min(3, Math.max(0, (now - last) / 16.7)); last = now;
    g.clearRect(0, 0, cv.width, cv.height);
    bits = bits.filter(b => b.life > 0 && b.y < cv.height + 20);
    for (const b of bits) {
      if (b.steam) {
        b.x += b.vx * f; b.y += b.vy * f; b.s += .9 * f; b.life -= .012 * f;
        const m = g.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.s), a = Math.max(0, Math.min(.75, b.life));
        m.addColorStop(0, `rgba(255,253,246,${a})`); m.addColorStop(.6, `rgba(214,204,186,${a * .5})`); m.addColorStop(1, 'rgba(214,204,186,0)');
        g.fillStyle = m; g.beginPath(); g.arc(b.x, b.y, b.s, 0, 7); g.fill(); continue;
      }
      b.vy += .32 * f; b.vx *= .985 ** f; b.x += b.vx * f; b.y += b.vy * f; b.r += .15 * f; b.life -= .009 * f; g.save(); g.globalAlpha = Math.max(0, Math.min(1, b.life * 2)); g.translate(b.x, b.y); g.rotate(b.r); g.scale(b.s / 24, b.s / 24); g.translate(-12, -12); g.fillStyle = b.c; g.fill(cog, 'evenodd'); g.lineWidth = 1; g.strokeStyle = '#4d3410'; g.stroke(cog); g.restore();
    }
    if (bits.length) raf = requestAnimationFrame(step); else cv.hidePopover();
  })(last);
}

/* ---------- start ---------- */
(async () => {
  try {
    base = (await api('/api/state')).data; rebuild();
    const { data } = await api('/api/ping');
    if (location.hash === '#brief') { history.replaceState(null, '', '/'); showBrief(data.brief); }
    else if (!ui.briefSeen) { ui.briefSeen = data.brief; render(); }
    else if (data.brief > ui.briefSeen) showBrief(data.brief);
    else render();
    setInterval(ping, 20000);
    addEventListener('focus', ping); // catch up at once after being in the background
  } catch (e) { console.error(e); $('#main').innerHTML = '<p class="empty">Ataraxia isn’t running. Reopen Ataraxia, then reload this page.</p>'; }
})();
