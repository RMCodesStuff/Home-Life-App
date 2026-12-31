// DOM rendering for every card. Takes a prepared `view` (see app.js buildView) and writes HTML.
import { icon, weatherIcon } from './icons.js';
import {
  datePart, hourKey, hourOf, addDays, addHours, dowShort, dowLong, fmtDateLong, fmtMonthDay, fmtClock, toLocal, relTime,
} from './time.js';
import { dayByDate, hoursBetween, nightLow } from './weather.js';
import { modelForDate, dayNote } from './insights.js';
import { yourDay } from './calendar.js';
import { workoutTitle, workoutDetail, trainClock } from './workout.js';
import { homeLabel, travelNote } from './travel.js';
import { osmTile, radarTile } from './phoenix.js';
import { LINKS } from './connections.js';
import { planCardHTML } from './planui.js';
import { isOpen, fineOpen } from './uistate.js';
import { calendarHidden } from './setupcheck.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** Escape, then turn *one phrase* into <em>. */
export const prose = (s) => esc(s).replace(/\*([^*]+)\*/g, '<em>$1</em>');
const r = (v) => (v == null ? '—' : Math.round(v));
const deg = (v) => (v == null ? '—' : `${Math.round(v)}°`);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** Wall-clock time at the place with `offset` for an epoch ms. */
export function clockAt(ms, offset) {
  if (!ms) return '';
  return fmtClock(toLocal(new Date(ms).toISOString(), offset));
}

// ---------- painting ----------
const painted = new WeakMap();
/** Fills an element (hidden when empty). Unchanged HTML leaves the DOM alone; focus (data-k) and sideways scroll survive. */
export function paint(el, html) {
  if (!el) return;
  el.hidden = !html;
  if (painted.get(el) === html) return;
  painted.set(el, html);
  const f = document.activeElement;
  const key = f && el.contains(f) ? f.getAttribute('data-k') : null;
  const strip = el.querySelector('[data-scroll]');
  const x = strip ? strip.scrollLeft : 0;
  el.innerHTML = html;
  const next = x ? el.querySelector('[data-scroll]') : null;
  if (next) next.scrollLeft = x;
  if (key) el.querySelector(`[data-k="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}

// ---------- shared pieces ----------
/** Attributes of a button that folds something open. */
export const fold = (key, open) => `type="button" data-toggle="${esc(key)}" data-k="${esc(key)}" aria-expanded="${open ? 'true' : 'false'}"`;
export const cardHead = (title, corner = '') => `<div class="card-h"><h2>${esc(title)}</h2>${corner ? `<span class="by">${esc(corner)}</span>` : ''}</div>`;
const chevron = () => icon('chevron', { size: 18 });
const tip = (name, text) => `<p class="tip">${icon(name, { size: 18 })}<span>${esc(text)}</span></p>`;
const plainRow = (label, text) => `<div class="row"><span class="k">${esc(label)}</span><span>${esc(text)}</span><span></span></div>`;

// ---------- the top bar ----------
export function topbarHTML(view) {
  if (view.status === 'onboarding') return '<b>home life</b>';
  const place = view.place || '';
  const today = view.date ? fmtDateLong(view.date) : '';
  const speak = view.canSpeak && view.settings.show.speak !== false
    ? `<button class="icon-btn" type="button" data-action="speak" data-k="speak" aria-pressed="${view.speaking ? 'true' : 'false'}" aria-label="${view.speaking ? 'stop reading' : 'read it to me'}">${icon(view.speaking ? 'stop' : 'speaker', { size: 19 })}</button>` : '';
  return `<b>${esc(today || 'home life')}</b>
    <a class="place" href="#settings/trips" data-k="place" aria-label="${esc(`${place}, trips`)}">${esc(place)}</a>
    <span class="grow"></span>${view.wxStale ? '<small>offline</small>' : ''}${view.status === 'ready' ? speak : ''}
    <button class="icon-btn${view.loading ? ' spinning' : ''}" type="button" data-action="refresh" data-k="refresh" aria-label="refresh">${icon('refresh', { size: 19 })}</button>`;
}

// ---------- the now card ----------
/** Hour labels read in order, "7am 8 9 … noon 1pm 2": am and pm only where they change. */
function hourLabeler() {
  let half = '';
  return (hour) => {
    if (hour === 0 || hour === 12) return hour ? 'noon' : 'midnight';
    const m = hour < 12 ? 'am' : 'pm';
    const label = `${hour % 12}${m === half ? '' : m}`;
    half = m;
    return label;
  };
}

/** The seven columns under the headline: now and every second hour after it, or 6am to 6pm for tomorrow. Pure. */
export function hourSteps(model, now, date = '') {
  const at = (time) => model.hours.find((h) => h.time === time);
  const steps = date
    ? Array.from({ length: 7 }, (_, i) => at(`${date}T${String(6 + i * 2).padStart(2, '0')}:00`))
    : Array.from({ length: 7 }, (_, i) => (i ? at(addHours(hourKey(now), i * 2)) : { ...model.current, time: hourKey(now), precipProb: at(hourKey(now))?.precipProb, now: true }));
  const labelFor = hourLabeler();
  return steps.filter((h) => h && h.temp != null).map((h) => {
    const label = h.now ? 'now' : labelFor(hourOf(h.time));
    return { label, temp: Math.round(h.temp), code: h.code, isDay: h.isDay, rain: h.precipProb >= 20 ? h.precipProb : 0 };
  });
}
const hoursHTML = (steps) => `<ol class="hours">${steps.map((h) => `<li>${h.label}${weatherIcon(h.code, h.isDay, { size: 19 })}<b>${h.temp}°</b>${h.rain ? `<span class="r">${h.rain}%</span>` : ''}</li>`).join('')}</ol>`;

/** The weather service wraps by hand: rejoin those lines, keeping blank lines and "*" items. Pure. */
export const unwrapAlert = (text) => String(text || '').replace(/\r/g, '').replace(/[ \t]+$/gm, '').replace(/([^\n])\n(?![ \t]*[\n*])[ \t]*/g, '$1 ').trim();

/** One accent line per weather alert (three at most); tap to read it. */
function alertsHTML(m, today) {
  return (m.alerts || []).slice(0, 3).map((a, i) => {
    let until = '';
    const loc = a.ends ? toLocal(a.ends, m.offset) : null;
    if (loc) until = ` until ${datePart(loc) === today ? fmtClock(loc) : `${dowShort(datePart(loc))} ${fmtClock(loc)}`}`;
    const open = isOpen(`alert:${i}`);
    return `<button class="tip alert" ${fold(`alert:${i}`, open)}>${icon('alert', { size: 18 })}<span>${esc(a.event.toLowerCase())}${esc(until)}</span></button>
      ${open ? `<p class="alert-body">${esc(unwrapAlert(a.description || a.headline))}</p>` : ''}`;
  }).join('');
}

/** "best from 3 to 5pm, 67°" from the writer's "3 to 5pm, 67°". */
const outsideText = (w) => (/^\d/.test(w) ? `best from ${w}` : w);

function moreHTML(view) {
  const t = view.tomorrow;
  const w = view.written;
  const h = view.home || {};
  const radar = t ? '' : radarHTML(view);
  const open = isOpen('more');
  const label = open ? 'less' : radar ? 'radar and more' : `more about ${t ? 'tomorrow' : 'today'}`;
  const power = h.power;
  return `<button class="fold" ${fold('more', open)}>${label}${chevron()}</button>
    ${open ? `<div class="more"><p class="said">${prose(t ? t.narrative : w.narrative)}</p>
      <div class="rows">${plainRow('outside', outsideText(t ? t.best_window : w.best_window))}${plainRow('umbrella', t ? t.umbrella : w.umbrella)}${power ? plainRow('power', power) : ''}</div>
      ${t ? '' : stripHTML(view)}${radar}</div>` : ''}`;
}

export function nowHTML(view) {
  const s = view.settings;
  if (view.status === 'onboarding') {
    return `${cardHead('good morning')}
      <p>tell me where home is and i'll have your weather and your day ready every morning.</p>
      <div class="picker" id="ob-picker"></div>
      <a class="text-btn" href="#settings/devices" data-k="setup-link">i have a setup link</a>`;
  }
  const homeName = (s.home.name || '').toLowerCase();
  if (view.status === 'loading') {
    return `<p class="vh" role="status">getting the weather for ${esc(homeName)}…</p>
      <div aria-hidden="true"><div class="sk big"></div><div class="sk mid"></div><div class="sk"></div><div class="sk short"></div></div>`;
  }
  if (view.status === 'error') {
    return `<div class="err-box"><p>couldn't get the weather for ${esc(homeName)}. ${esc(view.wxErrorText)}</p>
      <button class="btn btn-accent" type="button" data-action="retry" data-k="retry">try again</button></div>`;
  }
  const { ctx, written: w } = view;
  const t = view.tomorrow;
  const m = ctx.model;
  const today = datePart(ctx.now);
  const d = dayByDate(m, today) || {};
  const h = view.home || {};
  const umbrellaNow = t ? t.umbrella : view.umbrellaNow;
  const big = t ? t.high : m.current.temp;
  const sub = t ? `high ${deg(t.high)} · low ${deg(t.low)} · ${t.dow}` : `feels ${deg(m.current.feels)} · high ${deg(d.high)} · low ${deg(d.low)}`;
  const tips = [
    tip('shirt', t ? t.wear : w.wear),
    /^yes, /.test(umbrellaNow || '') ? tip('umbrella', `bring an umbrella, ${umbrellaNow.slice(5)}`) : '',
    !t && h.dust ? tip('wind', h.dust) : '',
    ...(h.kidTips || []).map((x) => tip('sun', x)),
  ].join('');
  return `<div class="now"><div class="temp" role="img" aria-label="${r(big)} degrees${t ? ' high' : ''}">${r(big)}<sup>°</sup></div>
      <div><p class="cond">${weatherIcon(t ? t.code : m.current.code, t ? 1 : m.current.isDay, { size: 22 })}${esc(t ? t.condition : w.condition)}</p><p class="sub">${esc(sub)}</p></div></div>
    ${alertsHTML(m, today)}
    <h1 class="hl">${esc(t ? t.headline_lead : w.headline_lead)} <em>${esc(t ? t.headline_accent : w.headline_accent)}</em></h1>
    ${tips}
    ${hoursHTML(hourSteps(t ? t.model : m, ctx.now, t ? t.date : ''))}
    ${moreHTML(view)}`;
}

/** From the evening start: tonight is the normal page, tomorrow (preselected) is tomorrow's edition. */
export function eveningHTML(view) {
  if (view.status !== 'ready' || !view.evening) return '';
  const b = (action, label, on) => `<button type="button" data-action="${action}" data-k="${action}" class="${on ? 'on' : ''}" aria-pressed="${on}">${label}</button>`;
  return `<div class="seg evening" role="group" aria-label="which day">${b('show-today', 'tonight', !view.tomorrow)}${b('show-tomorrow', 'tomorrow', !!view.tomorrow)}</div>`;
}

export const footText = (view) => (view.status === 'ready'
  ? [`updated ${clockAt(view.wxFetchedAt, view.ctx.model.offset)}`, view.writtenBy === 'claude' ? 'written by claude' : ''].filter(Boolean).join(' · ') : '');

// ---------- trip prep and park day ----------
const tickBox = (attrs, on) => `<input type="checkbox" class="tick" ${attrs}${on ? ' checked' : ''}>`;
const line = (name, text, cls = '') => `<p class="line${cls}">${icon(name, { size: 17 })}<span>${esc(text)}</span></p>`;

export function tripPrepHTML(view) {
  const p = view.trip && view.trip.prep;
  if (!p) return '';
  // a placeholder departure date is never counted down to
  const when = p.trip.departKnown === false ? '' : p.departsIn === 0 ? 'today' : p.departsIn === 1 ? 'tomorrow' : `in ${p.departsIn} days`;
  const list = (title, items) => (items.length ? `<h3 class="sub">${title}</h3><ul>${items.map((it) => `<li><label class="ticked">${tickBox(`data-trip="${esc(p.trip.id)}" data-check="${esc(it.key)}" data-k="${esc(`${p.trip.id}:${it.key}`)}"`, it.done)}<span>${esc(it.text)}</span></label></li>`).join('')}</ul>` : '');
  return `<section class="card" aria-label="trip prep">${cardHead(`${p.trip.city.toLowerCase()} trip`, when)}
    ${p.drive ? line('car', p.drive) : ''}${p.conflicts.map((c) => line('alert', c)).join('')}
    ${list('pack', p.packing)}${list('before you go', p.todo)}
    ${p.needsUpdate ? '<a class="text-btn" href="#settings/google" data-k="prep-update">update your google script for park hours and the drive</a>' : ''}
  </section>`;
}
export function parkDayHTML(view) {
  const parks = view.trip ? view.trip.park : [];
  if (!parks.length) return '';
  const when = parks[0].date === datePart(view.ctx.now) ? 'today' : 'tomorrow';
  return parks.map((p, i) => `<section class="card" aria-label="park day">${cardHead(p.name.toLowerCase(), when)}
      <p class="sub">${esc(p.hours || 'hours not posted yet')}</p>
      ${p.layer ? `<p class="tip">${icon('shirt', { size: 18 })}<span>${esc(p.layer)}</span></p>` : ''}
      <div class="rows">
        ${p.shows.map((x) => { const at = x.lastIndexOf(' · '); return `<div class="row two"><span>${esc(at > 0 ? x.slice(0, at) : x)}</span><span class="sub">${esc(at > 0 ? x.slice(at + 3) : '')}</span></div>`; }).join('')}
        ${p.waits.map((w) => `<div class="row two"><span>${esc(w.name)}</span><span class="sub">${esc(w.minutes)} min</span></div>`).join('')}
      </div>
      ${i === parks.length - 1 ? '<a class="text-btn" href="https://themeparks.wiki" target="_blank" rel="noopener">park data from themeparks.wiki</a>' : ''}
    </section>`).join('');
}
/** Park day replaces trip prep. */
export const topHTML = (view) => parkDayHTML(view) || tripPrepHTML(view);

// ---------- the 24 hours ----------
const COL = 52;
function smoothPath(pts) {
  if (pts.length < 2) return pts.length ? `M${pts[0][0]} ${pts[0][1]}` : '';
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i]; const p1 = pts[i]; const p2 = pts[i + 1]; const p3 = pts[i + 2] || p2;
    const lo = Math.min(p1[1], p2[1]); const hi = Math.max(p1[1], p2[1]);
    const c1y = Math.min(hi, Math.max(lo, p1[1] + (p2[1] - p0[1]) / 6));
    const c2y = Math.min(hi, Math.max(lo, p2[1] - (p3[1] - p1[1]) / 6));
    d += `C${(p1[0] + COL / 3).toFixed(1)} ${c1y.toFixed(1)} ${(p2[0] - COL / 3).toFixed(1)} ${c2y.toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}

export function stripHTML(view) {
  const { ctx } = view;
  const m = ctx.model;
  const nowH = hourKey(ctx.now);
  const hours = hoursBetween(m, nowH, addHours(nowH, 24)).filter((h) => h.temp != null);
  const n = hours.length;
  if (!n) return '';
  const W = n * COL; const H = 76; const top = 26; const bottom = 8;
  const temps = hours.map((h) => h.temp);
  const max = Math.max(...temps); const min = Math.min(...temps);
  const y = (t) => (max === min ? (top + H - bottom) / 2 : top + ((max - t) / (max - min)) * (H - top - bottom));
  const pts = hours.map((h, i) => [i * COL + COL / 2, y(h.temp)]);
  const sunMarks = new Map();
  for (const day of m.days) {
    if (day.sunrise) sunMarks.set(hourKey(day.sunrise), `sunrise ${fmtClock(day.sunrise).replace(/(am|pm)$/, '')}`);
    if (day.sunset) sunMarks.set(hourKey(day.sunset), `sunset ${fmtClock(day.sunset).replace(/(am|pm)$/, '')}`);
  }
  const row = (cls, cell) => `<div class="srow ${cls}" style="grid-template-columns:repeat(${n},${COL}px)">${hours.map((h, i) => `<span>${cell(h, i)}</span>`).join('')}</div>`;
  const labelFor = hourLabeler();
  const labels = hours.map((h, i) => (i ? labelFor(hourOf(h.time)) : 'now'));
  const spoken = hours.map((h) => `${fmtClock(h.time)} ${Math.round(h.temp)} degrees, ${h.precipProb ?? 0}% rain`).join('; ');
  return `<div class="strip" data-scroll data-k="strip" tabindex="0" role="group" aria-label="next 24 hours, scroll sideways">
    <p class="vh">${esc(spoken)}</p>
    <div aria-hidden="true" style="width:${W}px">
      <svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><path d="${smoothPath(pts)}"/>${pts.map(([x, yy], i) => `<circle cx="${x}" cy="${yy.toFixed(1)}" r="3"/><text x="${x}" y="${(yy - 10).toFixed(1)}">${Math.round(temps[i])}°</text>`).join('')}</svg>
      ${row('si', (h) => weatherIcon(h.code, h.isDay, { size: 19 }))}
      ${row('r', (h) => (h.precipProb >= 20 ? `${h.precipProb}%` : ''))}
      ${row('', (h, i) => labels[i])}
      ${row('sun', (h) => esc(sunMarks.get(h.time) || ''))}
    </div>
  </div>`;
}

export function radarHTML(view) {
  const rd = view.radar;
  if (!rd || !rd.grid || !rd.frame) return '';
  const { z, tiles, fx, fy } = rd.grid;
  const cell = (t) => `<img class="rt" alt="" loading="lazy" decoding="async" referrerpolicy="strict-origin-when-cross-origin" style="grid-column:${t.col + 1};grid-row:${t.row + 1}" src="${esc(osmTile(t, z))}">`
    + `<img class="rr" alt="" loading="lazy" decoding="async" style="grid-column:${t.col + 1};grid-row:${t.row + 1}" src="${esc(radarTile(rd.frame, t, z))}">`;
  return `<div class="radar" role="img" aria-label="rain radar around ${esc(view.ctx.model.place.name.toLowerCase())}">
      <div class="radar-frame"><div class="radar-grid">${tiles.map(cell).join('')}<span class="radar-dot" style="left:${(((1 + fx) / 3) * 100).toFixed(2)}%;top:${(((1 + fy) / 3) * 100).toFixed(2)}%"></span></div></div>
      <p class="radar-credit">radar${rd.ago ? ` ${esc(rd.ago)}` : ''} · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a> · <a href="https://www.rainviewer.com/" target="_blank" rel="noopener">weather data by RainViewer</a></p>
    </div>`;
}


// ---------- your day ----------
const ONLINE = /^https?:|zoom\.us|meet\.google|teams\.microsoft|webex/i;
/** The first part of an event's place, linked to the map. Online meetings get nothing. */
function placeLink(ev) {
  const loc = String(ev.location || '').trim();
  if (!loc || ONLINE.test(loc)) return '';
  return `<span class="s"><a href="https://www.google.com/maps/search/?api=1&amp;query=${encodeURIComponent(loc)}" target="_blank" rel="noopener">${esc(loc.split(',')[0].trim())}</a></span>`;
}
function eventRow(view, ev, { next, leaveId, leaveNotes }) {
  const now = view.ctx.now;
  const ongoing = !view.tomorrow && ev.ls <= now && ev.le > now;
  const hour = modelForDate(view.ctx, ev.date).hours.find((x) => x.time === hourKey(ev.ls));
  const tag = view.tags ? view.tags.get(ev.calendar) : null;
  const leaveBy = ev.travel && ev.travel.leaveBy;
  const drive = leaveNotes.get(ev.id);
  let under = drive ? `<span class="s${ev.id === leaveId && leaveBy ? ' soon' : ''}">${esc(drive)}</span>` : placeLink(ev);
  if (ongoing) under = `<span class="s">until ${esc(fmtClock(ev.le))}</span>`;
  return `<li class="ev${next ? ' next' : ''}"><span class="tm">${ongoing ? 'now' : esc(fmtClock(ev.ls))}</span>
    <span class="ti">${esc(ev.title)}${tag ? `<span class="who" style="--dot:var(--cal-${esc(tag.color)})">${esc(tag.label)}</span>` : ''}</span>
    <span class="wx">${hour && hour.temp != null ? `${weatherIcon(hour.code, hour.isDay, { size: 16 })}${deg(hour.temp)}` : ''}</span>${under}</li>`;
}

/** The first day after `date` with a timed event: "friday starts at 4pm with museum visit". Pure. */
export function nextStart(events, date, today) {
  const e = (events || []).filter((x) => !x.allDay && x.date > date).sort((a, b) => a.ls.localeCompare(b.ls))[0];
  if (!e) return '';
  const day = e.date === addDays(today, 1) ? 'tomorrow' : e.date <= addDays(today, 6) ? dowLong(e.date) : fmtMonthDay(e.date);
  return `${day} starts at ${fmtClock(e.ls)} with ${e.title}`;
}

const DEAD_LINK = "your calendar isn't showing. its link stopped working.";
const WRONG_LINK = "your calendar isn't showing. its google link doesn't lead to your script.";
const BROKEN_CAL = {
  unauthorized: () => `${calendarHidden()} its key doesn't match your google script.`, http: () => DEAD_LINK, 'bad-json': () => DEAD_LINK,
  address: () => WRONG_LINK, page: () => WRONG_LINK, script: () => "your calendar isn't showing. your google script ran into an error.",
};

export function yourDayHTML(view) {
  const { ctx } = view;
  const today = datePart(ctx.now);
  const date = view.target || today;
  const ahead = date !== today;
  const head = cardHead(ahead ? 'tomorrow' : 'your day', homeLabel(ctx.travel, date));
  const note = travelNote(ctx.travel, date);
  const top = (note ? line('suitcase', note) : '') + ((view.home && view.home.birthdays) || []).map((t) => line('gift', t)).join('');
  if (!view.calendarConnected) {
    return `${head}${top}<p>connect your google calendar and your day shows up here.</p>
      <a class="btn btn-accent" href="#settings/google" data-k="connect">connect google</a>`;
  }
  const broken = BROKEN_CAL[view.calErrorKind]?.();
  const notice = broken ? `<div class="notice">${icon('alert', { size: 20 })}<div>${esc(broken)}<br><a class="btn btn-accent" href="#settings/google" data-k="fix-cal">fix it</a></div></div>` : '';
  if (!view.hasCalendarData) {
    return `${head}${top}${notice || `<p class="sub">${view.calErrorKind ? "couldn't reach your calendar yet. try refresh." : 'checking your calendar…'}</p>`}`;
  }
  const from = view.calErrorKind ? clockAt(view.calFetchedAt, ctx.model.offset) : '';
  const v = yourDay(ctx.events, ctx.now, { date: ahead ? date : null });
  const conflicts = ((view.trip && view.trip.dayConflicts) || []).map((c) => line('alert', c)).join('');
  const allDay = v.chips.map((c) => line('calendar', c.title)).join('');
  const leaveNotes = new Map((view.written.leave_notes || []).filter((x) => x.note).map((x) => [x.id, x.note]));
  // the accent goes to the next departure that is still ahead
  const leave = v.upcoming.find((e) => e.travel && e.travel.leaveBy && e.travel.leaveBy >= ctx.now);
  const rows = v.upcoming.map((e) => eventRow(view, e, { next: !!v.next && e.id === v.next.id, leaveId: leave && leave.id, leaveNotes })).join('');
  const empty = rows ? '' : `<p class="sub">${ahead ? 'nothing on the clock tomorrow' : v.earlier ? "that's it for today" : 'nothing on the clock today'}</p>`;
  const after = [v.earlier ? `${v.earlier} earlier today` : '', nextStart(ctx.events, date, today), from && broken ? `from ${from}` : ''].filter(Boolean).join(' · ');
  const old = view.bridge && view.bridge.version < 2 ? '<a class="text-btn" href="#settings/google" data-k="update-script">update your google script to add inbox and drive times</a>' : '';
  return `${head}${notice}${top}${allDay}${conflicts}${rows ? `<ol>${rows}</ol>` : empty}
    ${after ? `<p class="after">${esc(after)}</p>` : ''}${from && !broken ? `<p class="note">showing your calendar from ${esc(from)}</p>` : ''}${old}`;
}

// ---------- the rundown ----------
const low = (t) => String(t || '').toLowerCase();
/** A mail row: one item links straight to it, several fold out into a list. */
function mailRow(key, label, items, textOf, detailOf) {
  if (!items.length) return null;
  const text = `${textOf(items[0])}${items.length > 1 ? ` · ${items.length - 1} more` : ''}`;
  if (items.length === 1 && items[0].url) return { key, label, text, href: items[0].url };
  if (items.length === 1 && textOf === detailOf) return { key, label, text }; // nothing more to unfold
  return { key, label, text, detail: items.map((x) => ({ text: detailOf(x), href: x.url || '' })) };
}
const hm = (sec) => `${Math.floor(sec / 3600)}h ${Math.round((sec % 3600) / 60)}m`;
function sleepRow(oura, note) {
  const sl = oura && oura.sleep;
  const ready = oura && oura.readiness && oura.readiness.score;
  if (!(sl && sl.totalSec) && ready == null) return null;
  const week = oura.week || {};
  const diff = sl && sl.totalSec && week.totalSecAvg ? Math.round((sl.totalSec - week.totalSecAvg) / 60) : 0;
  const rdiff = ready != null && week.readinessAvg != null ? Math.round(ready - week.readinessAvg) : 0;
  const detail = [
    diff ? `${Math.abs(diff)} min ${diff > 0 ? 'more' : 'less'} sleep than your week` : '',
    rdiff ? `readiness ${Math.abs(rdiff)} ${rdiff > 0 ? 'over' : 'under'} your week` : '',
    note || '',
  ].filter(Boolean).map((text) => ({ text }));
  return { key: 'sleep', label: 'sleep', text: [sl && sl.totalSec ? hm(sl.totalSec) : '', ready != null ? `readiness ${ready}` : ''].filter(Boolean).join(' · '), detail };
}
function dinnerRow(h, ahead) {
  const d = h.dinner;
  const thaw = ahead && h.thaw ? h.thaw.replace(/^thaw: /, '').replace(/ for tomorrow's .*$/, '') : '';
  if (!d && !thaw) return null;
  const m = d ? d.meals : {};
  const eat = d && d.eatBy ? d.eatBy.slice(d.eatBy.indexOf('eat by')) : '';
  const detail = [m.breakfast ? { text: `breakfast · ${low(m.breakfast.name)}` } : null, m.lunch ? { text: `lunch · ${low(m.lunch.name)}` } : null,
    { text: 'open meal plan', href: LINKS.mealPlan }].filter(Boolean);
  return { key: 'dinner', label: 'dinner', text: [m.dinner ? low(m.dinner.name) : 'nothing planned yet', eat, thaw].filter(Boolean).join(' · '), detail };
}
function workoutRow(p) {
  if (!p || p.state === 'rest') return null;
  const win = p.window ? `best ${trainClock(p.window.start).replace(/(am|pm)$/, '')} to ${fmtClock(p.window.end).replace(/(am|pm)$/, '')}` : '';
  const title = low(workoutTitle(p));
  if (p.state === 'done') return { key: 'workout', label: 'workout', text: title || 'done for today' };
  const detail = [workoutDetail(p), p.why.join(' · ')].filter(Boolean).map((text) => ({ text }));
  if (p.link) detail.push({ text: p.state === 'resume' ? 'resume in rack timer' : 'start in rack timer', href: p.link });
  return { key: 'workout', label: 'workout', text: [[low(p.title) || title, p.min ? `${p.min} min` : ''].filter(Boolean).join(', '), win].filter(Boolean).join(' · '), detail };
}
function moneyRow(m) {
  if (!m) return null;
  const b = m.budget;
  const text = m.line || (b ? b.text : '') || (m.bills.length ? `${m.bills.length} ${m.bills.length === 1 ? 'bill' : 'bills'} due` : '');
  const group = (head, list) => (list.length ? [{ head }, ...list.map((t) => ({ text: t }))] : []);
  const detail = [...group('due', m.bills.map((x) => x.text)), ...group('budget', b ? [m.line ? `${b.text} · ${b.status}` : b.status] : []), ...group('over budget', m.over), ...group('notable', m.notable)];
  return { key: 'money', label: 'money', text: text || 'see the details', detail };
}

/** The rundown's rows, in order. Tomorrow's edition stops after the yard. Pure. -> [{key,label,text,tick?,href?,detail?}] */
export function rundownRows(view) {
  const h = view.home || {};
  const ahead = !!view.tomorrow;
  const rows = (view.chores || []).map((c) => ({ key: c.key, label: c.label, text: c.text, tick: { done: c.done } }));
  const inbox = view.calendarConnected && view.bridge && view.bridge.version >= 2 && view.settings.show.inbox ? view.bridge.inbox : null;
  if (inbox && inbox.ok) {
    const nowMs = view.nowMs || Date.now();
    const notes = new Map(((view.written && view.written.package_notes) || []).map((x) => [x.id, x.note]));
    rows.push(mailRow('waiting', 'waiting', inbox.waiting, (w) => `${low(w.from || 'someone')} ${w.reason}`.trim(),
      (w) => [w.from || 'someone', w.subject || '(no subject)', relTime(w.date, nowMs)].filter(Boolean).join(' · ')));
    const pkg = (p) => notes.get(p.id) || `${low(p.merchant)}, ${p.status}`;
    rows.push(mailRow('package', 'package', inbox.packages, pkg, pkg));
  } else if (inbox && inbox.error !== 'disabled') {
    rows.push({ key: 'waiting', label: 'waiting', text: "couldn't read your mail just now" });
  }
  rows.push(dinnerRow(h, ahead), workoutRow(h.workout), h.yard ? { key: 'yard', label: 'yard', text: h.yard } : null);
  if (!ahead) {
    const r0 = h.rundown;
    rows.push(sleepRow(view.ctx && view.ctx.oura, view.written && view.written.body_note));
    if (r0) {
      rows.push(moneyRow(r0.money));
      const f = r0.fantasy;
      const list = f ? [...f.alerts, ...f.swaps, ...f.waivers] : [];
      if (f) rows.push({ key: 'fantasy', label: 'fantasy', text: f.line || `${list.length} to look at`, detail: list.map((text) => ({ text })) });
      const pl = r0.playlist;
      if (pl) rows.push({ key: 'playlist', label: 'playlist', text: pl.name, href: pl.url || '', detail: pl.url || !pl.why ? undefined : [{ text: pl.why }] });
    }
  }
  return rows.filter(Boolean);
}

const link = (href, inner, cls) => `<a class="${cls}" href="${esc(href)}" target="_blank" rel="noopener">${inner}</a>`;
function rowHTML(row) {
  const body = `<span class="k">${esc(row.label)}</span><span>${esc(row.text)}</span>`;
  const k = `data-k="${esc(`rd:${row.key}`)}"`;
  if (row.tick) return `<div><label class="row${row.tick.done ? ' done' : ''}">${body}${tickBox(`data-chore="${esc(row.key)}" ${k}`, row.tick.done)}</label></div>`;
  if (row.href) return `<div><a class="row" ${k} href="${esc(row.href)}" target="_blank" rel="noopener">${body}<span class="go">${icon('arrow-right', { size: 16 })}</span></a></div>`;
  if (!row.detail || !row.detail.length) return `<div><div class="row">${body}<span></span></div></div>`;
  const open = isOpen(`rd:${row.key}`);
  return `<div><button class="row" ${fold(`rd:${row.key}`, open)}>${body}${chevron()}</button>
    ${open ? `<div class="row-more">${row.detail.map((d) => (d.head ? `<p class="group">${esc(d.head)}</p>` : `<p>${d.href ? link(d.href, esc(d.text), 'text-btn') : esc(d.text)}</p>`)).join('')}</div>` : ''}</div>`;
}
export function rundownHTML(view) {
  const rows = rundownRows(view);
  const r0 = view.home && view.home.rundown;
  const note = r0 && r0.note && r0.forDate === view.target ? r0.note : ''; // only the note written for this day
  if (!rows.length && !note) return '';
  const by = r0 ? (r0.stale ? 'claude, yesterday' : r0.clock ? `claude, ${r0.clock}` : 'claude') : '';
  return `${cardHead('the rundown', by)}${note ? `<p class="said">${esc(note)}</p>` : ''}<div class="rows">${rows.map(rowHTML).join('')}</div>`;
}

// ---------- the week ----------
const cleanTitle = (t) => String(t || '').replace(/\s+/g, ' ').trim() || 'event';
/** One day's plans for the week: timed events (today: not yet ended) and the first all-day one. Pure. `events` are localized. */
export function weekPlans(events, date, now) {
  const today = datePart(now);
  const timed = (events || []).filter((e) => !e.allDay && e.date === date).sort((a, b) => a.ls.localeCompare(b.ls))
    .filter((e) => date !== today || e.le > now || (e.le === e.ls && e.ls >= now));
  const allDay = (events || []).find((e) => e.allDay && e.dates && e.dates.includes(date)) || null;
  return { timed, allDay };
}

/** Where each day is, as separators: "in portland" where an away stretch starts, "back in phoenix" where it ends. Pure. */
export function placeBreaks(travel, dates, homeName = '') {
  let at = '';
  return dates.map((date) => {
    const info = travel ? travel.dayInfo(date) : null;
    const city = info && info.where === 'away' && info.flag !== 'daytrip' ? info.trip.city.toLowerCase() : '';
    if (city === at) return '';
    at = city;
    return city ? `in ${city}` : `back in ${homeName.toLowerCase() || 'town'}`;
  });
}

/** The muted line above the week: what is coming up. */
export const soonText = (view) => (view.countdowns || []).map((c) => c.text).join(' · ');

export function weekHTML(view) {
  const { ctx } = view;
  const today = datePart(ctx.now);
  const dates = Array.from({ length: 10 }, (_, i) => addDays(today, i));
  const breaks = placeBreaks(ctx.travel, dates, view.settings.home.name);
  const items = dates.map((date, i) => {
    const m = modelForDate(ctx, date);
    const d = dayByDate(m, date);
    if (!d) return '';
    const lo = nightLow(m, date) ?? d.low;
    const { timed, allDay } = weekPlans(ctx.events, date, ctx.now);
    const open = isOpen(`wk:${date}`);
    const shown = open ? timed : timed.slice(0, 2);
    const park = view.trip && view.trip.parkTags[date];
    const note = park || dayNote(ctx, date);
    const more = timed.length > 2 ? `<button class="text-btn more-btn" ${fold(`wk:${date}`, open)}>${open ? 'less' : `+${timed.length - 2} more`}</button>` : '';
    return `${breaks[i] ? `<li class="in">${esc(breaks[i])}</li>` : ''}<li class="dy">
      <div class="d">${i === 0 ? 'today' : esc(dowShort(date))}<small>${+date.slice(8)}</small></div>
      <div class="p">${allDay ? `<b class="allday">${esc(cleanTitle(allDay.title))}</b>` : ''}${shown.map((e) => `<span><i>${esc(fmtClock(e.ls))}</i>${esc(cleanTitle(e.title))}</span>`).join('')}${more}${note ? `<span class="n">${esc(note)}</span>` : ''}</div>
      <div class="w">${weatherIcon(d.code, 1, { size: 24 })}<span><span class="vh">high </span>${deg(d.high)}</span><small><span class="vh">low </span>${deg(lo)}</small>${d.precipProbMax >= 20 ? `<span class="r"><span class="vh">rain </span>${d.precipProbMax}%</span>` : ''}</div>
    </li>`;
  }).join('');
  return `<h2 class="vh">ten days</h2><ol>${items}</ol>`;
}

// ---------- sun, air & wind ----------
const FINE_ORDER = ['sunrise', 'sunset', 'wind', 'aqi', 'uv', 'humidity', 'pressure'];
export function fineHTML(view) {
  const { ctx, written } = view;
  const d = dayByDate(ctx.model, datePart(ctx.now)) || {};
  const aqi = ctx.model.aqi;
  const sum = [d.sunset ? `sunset ${fmtClock(d.sunset)}` : '', aqi ? (aqi.value <= 100 ? 'air ok' : 'air poor') : ''].filter(Boolean).join(' · ');
  const open = fineOpen();
  const at = (x) => (FINE_ORDER.indexOf(x.key) + 1) || FINE_ORDER.length + 1;
  const stats = [...(written.fine || [])].sort((a, b) => at(a) - at(b)).map((x) => `<div><dt>${esc(x.label)}</dt><dd class="sv">${esc(x.value)}</dd><dd class="sn">${esc(x.note)}</dd></div>`).join('');
  return `<h2 class="vh">sun, air and wind</h2>
    <button class="li fine-btn" ${fold('fine', open)}>sun, air &amp; wind<span class="v">${esc(sum)}</span>${chevron()}</button>
    <h3 class="fine-title">sun, air &amp; wind</h3>
    <dl class="fine-grid${open ? '' : ' shut'}">${stats}</dl>`;
}

/** The trip plan card (hidden when `plan` is null). */
export const renderPlanCard = (plan, el) => paint(el, plan ? planCardHTML(plan) : '');

export function renderAll(view, els) {
  const ready = view.status === 'ready';
  paint(els.evening, eveningHTML(view));
  paint(els.now, nowHTML(view));
  renderPlanCard(view.plan, els.plan);
  paint(els.trip, ready ? topHTML(view) : '');
  paint(els.day, ready ? yourDayHTML(view) : '');
  paint(els.rundown, ready ? rundownHTML(view) : '');
  paint(els.foot, footText(view));
  paint(els.soon, ready ? esc(soonText(view)) : '');
  paint(els.week, ready ? weekHTML(view) : '');
  paint(els.fine, ready ? fineHTML(view) : '');
}
