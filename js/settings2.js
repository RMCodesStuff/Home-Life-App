// Settings → your stuff: calendars, chores, trips and the home extras.
import { esc } from './render.js';
import { TAG_COLORS } from './calendars.js';
import { CHORE_PRESETS } from './phoenix.js';
import { parseChecklist, checklistItems } from './tripprep.js';
import { fmtMonthDay, addDays, dowIndex } from './time.js';
import { placeLabel } from './geo.js';
import { card, cardTitle, live, note, sayLine, sw, seg, options, say } from './settings-base.js';

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DAY_PLURAL = ['sundays', 'mondays', 'tuesdays', 'wednesdays', 'thursdays', 'fridays', 'saturdays'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

// ---------- calendars ----------
function calendarRows(c) {
  const cals = c.st.calendars || [];
  if (!cals.length) return card(`<p>connect google to see your calendars.</p><p><a class="text-btn" href="#settings/google" data-k="to-google">open google</a></p>`);
  return card(cals.map((x, i) => {
    const key = `cal:${x.name}`;
    const open = c.memo.open.has(key);
    return `<div class="item" data-cal="${esc(x.name)}">
      <div class="item-top"><button type="button" class="li" data-fold="${esc(key)}" data-k="${esc(key)}" aria-expanded="${open}"><span class="item-name">${esc(x.name)}</span>${x.label ? `<span class="who t-${esc(x.color)}">${esc(x.label)}</span>` : ''}</button>
        <label class="switch"><input type="checkbox" data-k="${esc(key)}:show" data-f="show" aria-label="show ${esc(x.name)}"${x.show ? ' checked' : ''}></label></div>
      <div class="fold-body" data-fold-body="${esc(key)}"${open ? '' : ' hidden'}>
        <label class="lbl" for="cal-tag-${i}">tag on its events</label>
        <input type="text" id="cal-tag-${i}" data-k="${esc(key)}:label" data-f="label" maxlength="14" value="${esc(x.label)}" placeholder="no tag">
        <label class="lbl" for="cal-color-${i}">tag color</label>
        <select id="cal-color-${i}" data-k="${esc(key)}:color" data-f="color">${options([['', 'no color'], ...TAG_COLORS.map((t) => [t, t])], x.label ? x.color : '')}</select>
      </div></div>`;
  }).join(''), 'list');
}

export const calendars = {
  title: 'calendars',
  html: () => `${live('rows')}${note('switched off means hidden everywhere in the app.')}`,
  live: { rows: calendarRows },
  change(e, c) {
    const f = e.target.dataset.f;
    const row = e.target.closest('[data-cal]');
    if (!f || !row) return;
    const s = c.api.getSettings();
    const name = row.dataset.cal;
    const cur = { ...(s.calendars[name] || {}) };
    if (f === 'show') cur.show = e.target.checked;
    if (f === 'label') cur.label = e.target.value.trim().toLowerCase().slice(0, 14);
    if (f === 'color') cur.color = e.target.value;
    s.calendars[name] = cur;
    c.api.save(s, 'calendars');
    c.repaint(f !== 'label');
  },
};

// ---------- chores ----------
const PRESET_NAMES = { trash: 'trash night', recycling: 'recycling night', filter: 'ac filter (30 days)', pest: 'pest control (90 days)' };

/** "trash · thursdays", "ac filter · every 30 days". Pure. */
export function choreLine(chore) {
  const r = chore.rule || {};
  const when = r.type === 'weekly' ? DAY_PLURAL[r.day ?? 4] : r.type === 'weeks' ? `every ${r.n || 2} weeks` : `every ${r.n || 30} days`;
  return `${chore.name} · ${when}`;
}

function choreEditor(x, today) {
  const t = x.rule.type;
  const n = x.rule.n || (t === 'days' ? 30 : 2);
  const id = esc(x.id);
  const field = (f, label, control) => `<label class="lbl" for="ch-${f}-${id}">${label}</label>${control(`id="ch-${f}-${id}" data-f="${f}" data-k="ch-${f}-${id}"`)}`;
  const last = x.last || x.start;
  return `${field('name', 'name', (a) => `<input type="text" ${a} maxlength="30" value="${esc(x.name)}">`)}
    ${field('type', 'how often', (a) => `<select ${a}>${options([['weekly', 'every week'], ['weeks', 'every few weeks'], ['days', 'every few days']], t)}</select>`)}
    ${t === 'weekly' ? field('day', 'pickup day', (a) => `<select ${a}>${options(DAY_PLURAL.map((d, i) => [i, d]), x.rule.day ?? 4)}</select>`) : ''}
    ${t === 'weeks' ? `${field('n', 'every how many weeks', (a) => `<input type="number" ${a} min="2" max="8" value="${n}">`)}${field('start', 'a pickup date', (a) => `<input type="date" ${a} value="${esc(x.rule.start || '')}">`)}` : ''}
    ${t === 'days' ? field('n', 'every how many days', (a) => `<input type="number" ${a} min="1" max="365" value="${n}">`) : ''}
    ${t === 'days' ? `<p class="note">${last ? `last done ${esc(fmtMonthDay(last).toLowerCase())}` : 'not done yet'}</p>`
    : `${sw('data-f="bin"', x.kind !== 'task', 'a bin, out the night before', `ch-bin-${x.id}`)}${sw('data-f="holiday"', !!x.holiday, 'a day later after holidays', `ch-hol-${x.id}`)}`}
    <div class="acts">${t === 'days' ? `<button type="button" class="btn" data-act="done" data-k="ch-done-${id}"${x.last === today ? ' disabled' : ''}>done today</button>` : ''}<button type="button" class="text-btn" data-act="remove" data-k="ch-rm-${id}">remove</button></div>`;
}

function choreRows(c) {
  const list = c.s.chores || [];
  if (!list.length) return card('<p>no chores yet.</p>');
  return card(list.map((x) => {
    const key = `chore:${x.id}`;
    const open = c.memo.open.has(key);
    return `<div class="item" data-chore="${esc(x.id)}">
      <div class="item-top"><button type="button" class="li fold-head" data-fold="${esc(key)}" data-k="${esc(key)}" aria-expanded="${open}"><span class="item-name">${esc(choreLine(x))}</span><span class="edit">${open ? 'close' : 'edit'}</span></button></div>
      <div class="fold-body" data-fold-body="${esc(key)}"${open ? '' : ' hidden'}>${choreEditor(x, c.st.today || '')}</div></div>`;
  }).join(''), 'list');
}

export const chores = {
  title: 'chores',
  html: () => `${live('rows')}${card(`${cardTitle('add a chore')}<div class="acts">${CHORE_PRESETS.map((p) => `<button type="button" class="btn" data-preset="${p.key}">${esc(PRESET_NAMES[p.key] || p.name)}</button>`).join('')}<button type="button" class="btn" data-preset="custom">something else</button></div>`)}`,
  live: { rows: choreRows },
  click(b, c) {
    const s = c.api.getSettings();
    const today = c.st.today || '';
    if (b.dataset.preset) {
      const p = CHORE_PRESETS.find((x) => x.key === b.dataset.preset);
      const id = `c${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
      const chore = p ? JSON.parse(JSON.stringify({ id, name: p.name, kind: p.kind, rule: p.rule, holiday: !!p.holiday, last: null, start: today || null }))
        : { id, name: 'new chore', kind: 'task', rule: { type: 'days', n: 14 }, holiday: false, last: null, start: today || null };
      if (chore.rule.type === 'weeks' && !chore.rule.start && today) chore.rule.start = addDays(today, ((4 - dowIndex(today) + 7) % 7) || 7);
      s.chores = [...(s.chores || []), chore];
      c.memo.open.add(`chore:${id}`);
    } else {
      const row = b.closest('[data-chore]');
      if (!row) return;
      if (b.dataset.act === 'remove') s.chores = (s.chores || []).filter((x) => x.id !== row.dataset.chore);
      else if (b.dataset.act === 'done') { const x = s.chores.find((y) => y.id === row.dataset.chore); if (x) x.last = today; }
      else return;
    }
    c.api.save(s, 'chores');
    c.repaint(true);
    if (b.dataset.act === 'remove') c.focusTitle();
  },
  change(e, c) {
    const f = e.target.dataset.f;
    const row = e.target.closest('[data-chore]');
    if (!f || !row) return;
    const s = c.api.getSettings();
    const x = (s.chores || []).find((y) => y.id === row.dataset.chore);
    if (!x) return;
    const today = c.st.today || '';
    const v = e.target.value;
    if (f === 'name') x.name = v.trim().toLowerCase().slice(0, 30) || x.name;
    if (f === 'type') {
      x.rule = v === 'weekly' ? { type: v, day: 4 } : v === 'weeks' ? { type: v, n: 2, start: x.rule.start || today } : { type: 'days', n: 30 };
      if (v === 'days') { x.kind = 'task'; x.start = x.start || today; }
    }
    if (f === 'day') x.rule.day = +v;
    if (f === 'n') x.rule.n = Math.max(1, Math.min(365, parseInt(v, 10) || 1));
    if (f === 'start') x.rule.start = v || null;
    if (f === 'bin') x.kind = e.target.checked ? 'bin' : 'task';
    if (f === 'holiday') x.holiday = e.target.checked;
    c.api.save(s, 'chores');
    row.querySelector('.item-name').textContent = choreLine(x);
    c.repaint(f === 'type');
  },
};

// ---------- trips ----------
const md = (d) => fmtMonthDay(d).toLowerCase();
/** "portland · dec 8 to 14"; says so when an end of the trip isn't known. Pure. */
export function tripLine(t) {
  const city = String(t.city || '').toLowerCase();
  if (t.open) return `${city} · home date unknown`;
  if (t.departKnown === false) return `${city} · until ${md(t.returnDate)}`;
  const [a, b] = [md(t.departDate), md(t.returnDate)];
  if (a === b) return `${city} · ${a}`;
  return `${city} · ${a} to ${t.departDate.slice(0, 7) === t.returnDate.slice(0, 7) ? b.split(' ')[1] : b}`;
}

/** {shown: trips still coming or on now, hidden: the ones the person hid that haven't ended}. Pure. */
export function tripRows(settings, status) {
  const today = status.today || '';
  const ignore = (settings.trip && settings.trip.ignore) || [];
  const ids = new Set(ignore.map((x) => x.id));
  return {
    shown: (status.trips || []).filter((t) => !t.ignored && !ids.has(t.id) && (t.open || t.returnDate >= today)),
    hidden: ignore.filter((x) => !x.until || x.until >= today),
  };
}

function tripList(c) {
  const { shown, hidden } = tripRows(c.s, c.st);
  const today = c.st.today || '';
  const rows = shown.map((t) => {
    const now = t.departDate <= today;
    return `<div class="li"><span>${esc(tripLine(t))}</span><button type="button" class="text-btn v" data-act="hide" data-id="${esc(t.id)}" data-k="hide-${esc(t.id)}">${now ? "i'm home" : 'not a trip'}</button></div>`;
  }).join('');
  const gone = hidden.map((x) => `<div class="li"><span class="note">${esc(String(x.city || '').toLowerCase())}${x.until ? ` · until ${esc(md(x.until))}` : ''}</span><button type="button" class="text-btn v" data-act="unhide" data-id="${esc(x.id)}" data-k="unhide-${esc(x.id)}">show again</button></div>`).join('');
  return `${card(rows || '<p class="li">no trips coming up.</p>', 'list')}${gone ? `<p class="group">hidden</p>${card(gone, 'list')}` : ''}`;
}

export const trips = {
  title: 'trips',
  html: (c) => {
    const m = c.s.trip.manual;
    return `${live('list')}
      ${card(`${cardTitle('add a trip')}<div class="city-picker" data-picker="trip"></div>
        <div class="pair"><div><label class="lbl" for="trip-depart">leave</label><input type="date" id="trip-depart" data-k="depart" value="${esc(m ? m.departDate : '')}"></div>
        <div><label class="lbl" for="trip-return">back home</label><input type="date" id="trip-return" data-k="return" value="${esc(m ? m.returnDate : '')}"></div></div>
        <div class="acts"><button type="button" class="btn btn-accent" data-act="save-trip" data-k="save-trip">save trip</button><button type="button" class="btn" data-act="clear-trip" data-k="clear-trip"${m ? '' : ' hidden'}>remove trip</button></div>${sayLine('trip')}`)}
      ${card(`${sw('data-show="tripPrep"', c.s.show.tripPrep !== false, 'trip prep, 3 days before')}${sw('data-show="parks"', c.s.show.parks !== false, 'park days: hours, shows, waits')}${live('parks')}`, 'list')}
      ${card(`<label class="lbl" for="trip-checklist">before you go, one per line</label>
        <textarea id="trip-checklist" data-k="checklist" rows="5" spellcheck="false">${esc(checklistItems(c.s.trip.checklist).join('\n'))}</textarea>`)}`;
  },
  live: {
    list: tripList,
    parks: (c) => {
      const x = c.st.bridgeExtras || {};
      return (c.problems({ parks: x.parks, tripDrive: x.tripDrive }) || []).map((t) => `<p class="note under">${esc(t)}</p>`).join('');
    },
  },
  mount(c) {
    const m = c.s.trip.manual;
    c.memo.place = m ? { name: m.city, region: m.region || '', lat: m.lat, lon: m.lon, countryCode: m.countryCode || '' } : null;
    c.picker(c.root.querySelector('[data-picker="trip"]'), {
      prefix: 'trip', locate: false, placeholder: 'where to? search for a city',
      onPick: (place) => {
        c.memo.place = place;
        c.root.querySelector('#trip-search').value = placeLabel(place);
        say(c.root, 'trip', 'now pick the dates, then save.');
      },
    });
    if (c.memo.place) c.root.querySelector('#trip-search').value = placeLabel(c.memo.place);
  },
  click(b, c) {
    const act = b.dataset.act;
    const s = c.api.getSettings();
    const $ = (id) => c.root.querySelector(`#${id}`);
    if (act === 'hide' || act === 'unhide') {
      const list = s.trip.ignore || [];
      if (act === 'unhide') s.trip.ignore = list.filter((x) => x.id !== b.dataset.id);
      else {
        const t = (c.st.trips || []).find((x) => x.id === b.dataset.id);
        if (!t) return;
        s.trip.ignore = [...list.filter((x) => x.id !== t.id), { id: t.id, city: t.city, until: t.returnDate }];
      }
      c.api.save(s, 'trip');
      c.repaint(true);
      c.focusTitle();
    } else if (act === 'save-trip') {
      const place = c.memo.place;
      const dep = $('trip-depart').value; const ret = $('trip-return').value;
      const wrong = !place ? "search for where you're going first." : !dep || !ret ? 'pick the day you leave and the day you get back.' : ret < dep ? 'the day you get back is before the day you leave.' : '';
      if (wrong) { say(c.root, 'trip', wrong, true); return; }
      s.trip.manual = { city: place.name, region: place.region || '', countryCode: place.countryCode || '', lat: place.lat, lon: place.lon, departDate: dep, returnDate: ret };
      c.api.save(s, 'trip');
      c.root.querySelector('[data-act="clear-trip"]').hidden = false;
      say(c.root, 'trip', `saved. ${tripLine(s.trip.manual)}.`);
      c.repaint();
    } else if (act === 'clear-trip') {
      s.trip.manual = null;
      c.api.save(s, 'trip');
      c.memo.place = null;
      for (const id of ['trip-search', 'trip-depart', 'trip-return']) $(id).value = '';
      b.hidden = true;
      say(c.root, 'trip', 'removed.');
      c.repaint();
    }
  },
  change(e, c) {
    if (e.target.id !== 'trip-checklist') return;
    const s = c.api.getSettings();
    s.trip.checklist = parseChecklist(e.target.value);
    c.api.save(s, 'checklist');
    e.target.value = checklistItems(s.trip.checklist).join('\n');
  },
};

// ---------- home extras ----------
const pills = (name, labels, chosen, offset = 0) => `<div class="pills" role="group" aria-label="${name}">${labels.map((l, i) => `<label class="pill"><input type="checkbox" class="vh" data-k="${name}-${i + offset}" data-pill value="${i + offset}"${chosen.includes(i + offset) ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div>`;

const windows = (c) => (c.s.phoenix.power.windows || []).map((w, i) => `<div class="win" data-win="${i}">
    ${pills(`peak days ${i + 1}`, DAYS, w.days || [])}
    <div class="pair"><div><label class="lbl" for="pp-start-${i}">starts</label><input type="time" id="pp-start-${i}" data-k="pp-start-${i}" data-f="start" value="${esc(w.start)}"></div>
      <div><label class="lbl" for="pp-end-${i}">ends</label><input type="time" id="pp-end-${i}" data-k="pp-end-${i}" data-f="end" value="${esc(w.end)}"></div></div>
    <button type="button" class="text-btn" data-act="remove-win" data-k="pp-rm-${i}">remove these hours</button></div>`).join('');

export const extras = {
  title: 'home extras',
  html: (c) => {
    const ph = c.s.phoenix;
    return `${card(`${sw('data-act="power"', ph.power.enabled, 'power peak hours and pre-cooling')}<div data-when="power"${ph.power.enabled ? '' : ' hidden'}>
        ${live('windows')}<button type="button" class="text-btn" data-act="add-win" data-k="add-win">add peak hours</button>
        ${seg('ppmode', 'which days', [['months', 'these months'], ['hot', 'when it hits 90°']], ph.power.mode === 'hot' ? 'hot' : 'months')}
        <div data-group="months">${pills('months', MONTHS, ph.power.months || [], 1)}</div></div>`)}
      ${card(`${sw('data-act="water"', ph.watering.enabled, 'watering: skip or water')}<div data-when="water"${ph.watering.enabled ? '' : ' hidden'}>
        <div data-group="wdays">${pills('watering days', DAYS, ph.watering.days || [])}</div></div>`)}
      ${card(`${sw('data-show="dust"', c.s.show.dust !== false, 'dusty air warnings')}${sw('data-show="radar"', c.s.show.radar !== false, 'rain radar when rain is near')}${sw('data-show="kidTips"', c.s.show.kidTips !== false, 'heat and sun tips for kids')}`, 'list')}`;
  },
  live: { windows },
  click(b, c) {
    const s = c.api.getSettings();
    const p = s.phoenix.power;
    if (b.dataset.act === 'add-win') p.windows = [...(p.windows || []), { days: [1, 2, 3, 4, 5], start: '16:00', end: '19:00' }];
    else if (b.dataset.act === 'remove-win') p.windows.splice(+b.closest('[data-win]').dataset.win, 1);
    else return;
    c.api.save(s, 'phoenix');
    c.repaint(true);
  },
  change(e, c) {
    const t = e.target;
    const s = c.api.getSettings();
    const ph = s.phoenix;
    const checked = (el) => [...el.querySelectorAll('input[data-pill]:checked')].map((x) => +x.value);
    const win = t.closest('[data-win]');
    if (t.dataset.act === 'power' || t.dataset.act === 'water') {
      (t.dataset.act === 'power' ? ph.power : ph.watering).enabled = t.checked;
      c.root.querySelector(`[data-when="${t.dataset.act}"]`).hidden = !t.checked;
    } else if (t.name === 'ppmode') ph.power.mode = t.value;
    else if (win) {
      const w = ph.power.windows[+win.dataset.win];
      if (!w) return;
      w.days = checked(win);
      for (const f of ['start', 'end']) { const v = win.querySelector(`[data-f="${f}"]`).value; if (/^\d{2}:\d{2}$/.test(v)) w[f] = v; }
    } else if (t.closest('[data-group="months"]')) ph.power.months = checked(t.closest('[data-group]'));
    else if (t.closest('[data-group="wdays"]')) ph.watering.days = checked(t.closest('[data-group]'));
    else return;
    c.api.save(s, 'phoenix');
  },
};
