// "Coming up" on the week page: US holidays (computed), the next trip, and birthdays. Pure.
import { diffDays } from './time.js';

const p2 = (n) => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${p2(m)}-${p2(d)}`;
const weekday = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();
/** The nth (1-based) given weekday (0 = sunday) of a month. */
function nthWeekday(y, m, wd, n) { return iso(y, m, 1 + ((wd - weekday(y, m, 1) + 7) % 7) + 7 * (n - 1)); }
/** The last given weekday of a month. */
function lastWeekday(y, m, wd) {
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return iso(y, m, last - ((weekday(y, m, last) - wd + 7) % 7));
}
/** Easter Sunday (Gregorian), "YYYY-MM-DD". */
export function easter(y) {
  const a = y % 19; const b = Math.floor(y / 100); const c = y % 100;
  const d = Math.floor(b / 4); const e = b % 4; const f = Math.floor((b + 8) / 25); const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30; const i = Math.floor(c / 4); const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7; const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31); const day = ((h + l - 7 * m + 114) % 31) + 1;
  return iso(y, month, day);
}

/** The year's US holidays we count down to: [{key, label, date}]. */
export function holidays(y) {
  return [
    { key: 'newyear', label: 'new year', date: iso(y, 1, 1) },
    { key: 'easter', label: 'easter', date: easter(y) },
    { key: 'mothers', label: "mother's day", date: nthWeekday(y, 5, 0, 2) },
    { key: 'memorial', label: 'memorial day', date: lastWeekday(y, 5, 1) },
    { key: 'july4', label: 'independence day', date: iso(y, 7, 4) },
    { key: 'labor', label: 'labor day', date: nthWeekday(y, 9, 1, 1) },
    { key: 'thanksgiving', label: 'thanksgiving', date: nthWeekday(y, 11, 4, 4) },
    { key: 'xmaseve', label: 'christmas eve', date: iso(y, 12, 24) },
    { key: 'christmas', label: 'christmas', date: iso(y, 12, 25) },
  ];
}

/** "in 4 days", "tomorrow", "today". */
export const whenWords = (days) => (days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`);

const firstName = (n) => String(n || '').trim().split(/\s+/)[0].toLowerCase();

/**
 * Up to `max` things coming up within `within` days of `today`, soonest first.
 * trips: [{city, departDate}], birthdays: the bridge's `birthdays` section ({ok, upcoming:[{name, date}]}) or null.
 * -> [{key, label, date, days, text}]
 */
export function countdowns({ today, trips = [], birthdays = null, within = 60, max = 3 } = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today || '')) return [];
  const y = +today.slice(0, 4);
  const all = [];
  for (const yr of [y, y + 1]) for (const h of holidays(yr)) if (h.key !== 'xmaseve') all.push({ ...h, kind: 0 }); // christmas is the one counted down
  for (const t of Array.isArray(trips) ? trips : []) {
    if (t && t.city && t.departKnown !== false && /^\d{4}-\d{2}-\d{2}$/.test(t.departDate || '')) all.push({ key: `trip:${t.departDate}:${String(t.city).toLowerCase()}`, label: `trip to ${String(t.city).toLowerCase()}`, date: t.departDate, kind: 1 });
  }
  if (birthdays && birthdays.ok && Array.isArray(birthdays.upcoming)) {
    for (const p of birthdays.upcoming) {
      if (p && p.name && /^\d{4}-\d{2}-\d{2}$/.test(p.date || '')) all.push({ key: `bday:${p.date}:${firstName(p.name)}`, label: `${firstName(p.name)}'s birthday`, date: p.date, kind: 2 });
    }
  }
  const seen = new Set();
  return all.map((x) => ({ ...x, days: diffDays(x.date, today) }))
    .filter((x) => x.days >= 0 && x.days <= within)
    .sort((a, b) => a.days - b.days || a.kind - b.kind || a.label.localeCompare(b.label))
    .filter((x) => { const k = `${x.date}|${x.label}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, max)
    .map(({ key, label, date, days }) => ({ key, label, date, days, text: `${label} ${whenWords(days)}` }));
}
