// Trip detection from flights and other calendar events. geocode(text) is injected (cached + rate limited elsewhere).
import { haversineMiles, US_STATES } from './geo.js';
import { loadAirports, airportByCode, airportByCity, cityKey } from './airports.js';
import { addDays, diffDays, fmtMonthDay, fmtDateRange, dowShort, dowLong } from './time.js';
import { eventDates } from './calendar.js';

export const NOT_A_PLACE = /^https?:|zoom\.us|meet\.google|teams\.microsoft|webex|^online$/i;
const AWAY_MILES = 75;
const CLUSTER_MILES = 50;
const HOME_AIRPORT_MILES = 100;
const CONNECTION_MS = 10 * 3600000; // a shorter stop is a change of planes
const HOMEWARD_DAYS = 10; // with only the flight home left on the calendar, this close means you're away now

const span = (ev) => {
  const dates = eventDates(ev);
  return { start: dates[0], last: dates[dates.length - 1], end: ev.allDay ? ev.end.slice(0, 10) : dates[0], n: dates.length };
};

// ---------- reading a flight ----------
const FLIGHT_NO = /\b(?:[A-Z]{2}|[A-Z]\d|\d[A-Z]) ?\d{1,4}\b/;
const FLIGHT_WORD = /\b(?:flight|fly|flying)\b|[\u2708\u{1F6EB}\u{1F6EC}]/iu;
const CODE_PAIR = /(?<![A-Za-z])([A-Z]{3})\s*(?:-|–|—|→|>|\/|\bto\b)\s*([A-Z]{3})(?![A-Za-z])/;
const CODE_ONLY = /^[A-Z]{3}$/;

/** What a timed event says about a flight: {toText, toCode, fromCode, fromText} ('' when unsaid), or null. */
export function parseFlight(ev) {
  if (!ev || ev.allDay) return null;
  const title = String(ev.title || '').trim();
  const loc = String(ev.location || '').trim();
  const out = { toText: '', toCode: '', fromCode: '', fromText: '' };
  const pair = CODE_PAIR.exec(title) || CODE_PAIR.exec(loc);
  const looks = FLIGHT_WORD.test(title) || FLIGHT_WORD.test(loc) || FLIGHT_NO.test(title);
  if (pair && looks) [, out.fromCode, out.toCode] = pair;
  // Google's own format, from Gmail: "Flight to Portland (UA 1111)" at "Phoenix PHX"
  const to = /^[^\p{L}]*flight to\s+(.+)$/iu.exec(title);
  if (to) {
    let text = to[1].trim();
    const paren = /\s*\(([^)]*)\)\s*$/.exec(text);
    if (paren) {
      text = text.slice(0, paren.index);
      if (CODE_ONLY.test(paren[1])) out.toCode = paren[1];
    }
    text = text.replace(new RegExp(`\\s+${FLIGHT_NO.source}$`), '').trim();
    if (CODE_ONLY.test(text)) out.toCode = text;
    else if (!CODE_PAIR.test(text)) out.toText = text;
  }
  if (!out.toText && !out.toCode) return null;
  if (!out.fromCode && loc && !NOT_A_PLACE.test(loc)) {
    const at = /^([^\d,]*?)\s*\(?\b([A-Z]{3})\)?$/.exec(loc);
    if (at) [, out.fromText, out.fromCode] = at;
    else out.fromText = loc;
  }
  return out;
}

/** Timed events that are flights, with their times. `sure`: it carries a code or a flight number. */
function readFlights(events) {
  const out = [];
  for (const ev of events) {
    const f = parseFlight(ev);
    const dep = f ? Date.parse(ev.start) : NaN;
    if (Number.isNaN(dep)) continue;
    const arr = Date.parse(ev.end);
    out.push({ ...f, ev, dep, arr: Number.isNaN(arr) ? dep : arr, depDate: ev.start.slice(0, 10), sure: !!(f.fromCode || f.toCode || FLIGHT_NO.test(ev.title)) });
  }
  return out.sort((a, b) => a.dep - b.dep);
}

/**
 * Places both ends of each flight. An end is {lat, lon, city, region, code, home} or null.
 * Returns the flights (without duplicates) that have a destination, and the events they account for.
 */
async function placeFlights(read, { list, home, geocode }) {
  const homeAirport = list.reduce((best, a) => (!best || haversineMiles(home, a) < haversineMiles(home, best) ? a : best), null);
  const lookup = async (text) => { try { return (text && (await geocode(text))) || null; } catch { return null; } };
  const end = async (airport, text, code) => {
    const g = airport || await lookup(text);
    if (!g || !Number.isFinite(g.lat)) return null;
    return {
      lat: g.lat, lon: g.lon, city: text && airport ? text.split(',')[0].trim() : g.city || text || 'away',
      region: airport ? US_STATES[airport.state] || '' : g.region || '', code: airport ? airport.code : code,
      home: haversineMiles(home, g) <= HOME_AIRPORT_MILES,
    };
  };
  const flights = [];
  const used = new Set();
  const seen = new Set();
  for (const f of read) {
    const others = read.filter((x) => x !== f);
    const country = homeAirport ? homeAirport.country : '';
    const fromAirport = airportByCode(list, f.fromCode)
      || airportByCity(list, f.fromText, { country, prefer: others.map((x) => x.toCode).filter(Boolean) });
    const toAirport = airportByCode(list, f.toCode)
      || airportByCity(list, f.toText, { country: fromAirport ? fromAirport.country : country, prefer: others.map((x) => x.fromCode).filter(Boolean) });
    // "flight to quality" is only a flight when it names a city with an airport
    if (!f.sure && !toAirport && list.length) continue;
    used.add(f.ev);
    // a bare code means nothing to the geocoder unless it is all we have
    const to = await end(toAirport, f.toText || (list.length ? '' : f.toCode), f.toCode);
    if (!to) continue;
    const key = `${f.dep}|${to.code || cityKey(to.city)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const from = await end(fromAirport, f.fromText || (list.length ? '' : f.fromCode), f.fromCode);
    flights.push({ ...f, from, to });
  }
  return { flights, used };
}

// ---------- flights to trips ----------
/** Splits flights into journeys away from home: each ends on landing at home, or when the next one leaves from home. */
function tours(flights) {
  const out = [];
  let legs = [];
  flights.forEach((f, i) => {
    legs.push(f);
    const next = flights[i + 1];
    if (f.to.home) out.push({ legs, back: f, leftBy: null });
    else if (!next || (next.from && next.from.home)) out.push({ legs, back: null, leftBy: next || null });
    else return;
    legs = [];
  });
  return out;
}

function flightTrips(flights, today, windowDays) {
  const trips = [];
  tours(flights).forEach(({ legs, back, leftBy }, n) => {
    const first = legs[0];
    const startsAway = !!(first.from && !first.from.home);
    const stops = [];
    // only the flight home is left on the calendar: you are there now, since some day we can't see
    if (startsAway && n === 0 && diffDays(first.depDate, today) <= HOMEWARD_DAYS) stops.push({ place: first.from, origin: true, arr: null, leave: first });
    legs.forEach((leg, i) => { if (!leg.to.home) stops.push({ place: leg.to, arr: leg.arr, leave: legs[i + 1] || leftBy }); });
    const stay = (s) => (s.leave ? s.leave.dep - s.arr : Infinity);
    if (!startsAway && back && stops.length && first.depDate === back.depDate) {
      const s = stops.reduce((a, b) => (stay(b) > stay(a) ? b : a));
      trips.push(mkTrip(s.place, first.depDate, first.depDate, false, { source: 'flight', outAt: s.arr, homeAt: back.arr, flightDates: [first.depDate] }));
      return;
    }
    const real = stops.filter((s) => s.origin || stay(s) >= CONNECTION_MS);
    let departDate = first.depDate;
    real.forEach((s, i) => {
      const last = i === real.length - 1;
      if (s.origin) departDate = addDays(today, -2);
      const open = !s.leave;
      let returnDate = open ? addDays(today, windowDays) : s.leave.depDate;
      if (open && returnDate <= departDate) returnDate = addDays(departDate, 1);
      const t = mkTrip(s.place, departDate, returnDate, returnDate > departDate, {
        source: 'flight', outAt: s.arr, homeAt: last && back ? back.arr : null,
        flightDates: [s.origin ? null : departDate, open ? null : returnDate].filter(Boolean),
      });
      if (s.origin) Object.assign(t, { departKnown: false, id: tripId(t.city, returnDate) });
      if (open) t.open = true;
      if (!last) t.continues = true;
      trips.push(t);
      departDate = returnDate;
    });
  });
  return trips;
}

// ---------- fitting flights and other events together ----------
const byDepart = (a, b) => a.departDate.localeCompare(b.departDate);
const sharedNights = (a, b) => diffDays(a.returnDate < b.returnDate ? a.returnDate : b.returnDate, a.departDate > b.departDate ? a.departDate : b.departDate);

/** A flight trip and the overnight calendar trips on the same nights: the calendar says where, the two together say when. */
function fit(f, cals, today) {
  const out = cals.slice().sort(byDepart).map((c) => ({ ...c }));
  const first = out[0];
  const last = out[out.length - 1];
  const realStart = f.departKnown !== false || first.departDate <= f.departDate;
  if (f.departDate < first.departDate) first.departDate = f.departDate;
  // with no flight home, a stay that hasn't ended is the best word on when you leave
  const stillOpen = f.open && last.returnDate < today;
  if (stillOpen || (!f.open && f.returnDate > last.returnDate)) last.returnDate = f.returnDate;
  out.slice(1).forEach((next, i) => { Object.assign(out[i], { returnDate: next.departDate, continues: true }); });
  Object.assign(first, { source: 'flight', outAt: f.outAt, flightDates: f.flightDates });
  Object.assign(last, { source: 'flight', homeAt: f.homeAt, flightDates: f.flightDates });
  if (stillOpen) last.open = true;
  if (f.continues) last.continues = true;
  for (const t of out) {
    t.lodging = t.returnDate > t.departDate;
    t.id = tripId(t.city, t.departDate);
  }
  if (!realStart) Object.assign(first, { departKnown: false, id: tripId(first.city, first.returnDate) });
  return out;
}

function combine(fromFlights, fromEvents, today) {
  const assigned = new Map();
  const loose = [];
  for (const c of fromEvents) {
    const hits = c.lodging ? fromFlights.filter((f) => f.lodging && sharedNights(c, f) > 0) : [];
    if (!hits.length) loose.push(c);
    else if (hits.length === 1) assigned.set(hits[0], [...(assigned.get(hits[0]) || []), c]);
    // one long event over several flown stops: the flights know better
  }
  const all = [...fromFlights.flatMap((f) => (assigned.has(f) ? fit(f, assigned.get(f), today) : [f])), ...loose];
  const overnight = all.filter((t) => t.lodging);
  const flown = new Set(all.filter((t) => !t.lodging && t.source === 'flight').map((t) => t.departDate));
  return all
    .filter((t) => t.lodging || (!overnight.some((o) => t.departDate >= o.departDate && t.departDate <= o.returnDate) && !(t.source === 'calendar' && flown.has(t.departDate))))
    .sort(byDepart);
}

/** Drops `continues` where the following trip is gone, so the change day is a way home again. */
function chained(trips) {
  return trips.map((t) => {
    if (!t.continues || trips.some((x) => x !== t && x.departDate === t.returnDate)) return t;
    const { continues, ...rest } = t;
    return rest;
  });
}

const ignored = (t, ignore) => ignore.some((x) => x && (x.id === t.id || (x.until === t.returnDate && cityKey(x.city) === cityKey(t.city))));

/** `ignore`: trips the user hid, [{id, city, until}]. `airports` loads the airport list, only when something looks like a flight. */
export async function detectTrips({ events, home, today, geocode, windowDays = 14, ignore = [], airports = loadAirports, now }) {
  const read = readFlights(events || []);
  let list = [];
  if (read.length) { try { list = (await airports()) || []; } catch { list = []; } }
  const { flights, used } = await placeFlights(read, { list, home, geocode });
  const fromEvents = await eventTrips({ events: (events || []).filter((e) => !used.has(e)), home, today, geocode, windowDays });
  const trips = combine(flightTrips(flights, today, windowDays), fromEvents, today);
  return buildResult(chained(trips.filter((t) => !ignored(t, ignore || []))), { now });
}

/** Trips from events with a far-away location (flights are handled above). */
async function eventTrips({ events, home, today, geocode, windowDays }) {
  const lastDay = addDays(today, windowDays - 1);
  const cands = [];
  for (const ev of events) {
    const loc = (ev.location || '').trim();
    if (!loc || NOT_A_PLACE.test(loc)) continue;
    const sp = span(ev);
    if (sp.last < today || sp.start > lastDay) continue;
    cands.push({ ev, loc, sp });
  }
  // multi-day all-day events first, then soonest
  const byLoc = new Map();
  for (const c of cands) {
    const rank = (c.ev.allDay && c.sp.n >= 2 ? 0 : 1) * 1e6 + diffDays(c.sp.start, today) + 1000;
    const cur = byLoc.get(c.loc);
    if (cur === undefined || rank < cur) byLoc.set(c.loc, rank);
  }
  const locs = [...byLoc.entries()].sort((a, b) => a[1] - b[1]).map((x) => x[0]);
  const coords = new Map();
  for (const loc of locs) {
    let g = null;
    try { g = await geocode(loc); } catch { g = null; }
    coords.set(loc, g || null);
  }
  const away = [];
  for (const c of cands) {
    const g = coords.get(c.loc);
    if (!g || !Number.isFinite(g.lat)) continue;
    if (haversineMiles(home, g) > AWAY_MILES) away.push({ ...c, g });
  }
  away.sort((a, b) => a.sp.start.localeCompare(b.sp.start));

  // union-find clustering: nearby locations with touching/overlapping dates
  const parent = away.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < away.length; i++) {
    for (let j = i + 1; j < away.length; j++) {
      const a = away[i]; const b = away[j];
      const touch = a.sp.start <= b.sp.end && b.sp.start <= a.sp.end;
      if (touch && haversineMiles(a.g, b.g) <= CLUSTER_MILES) parent[find(j)] = find(i);
    }
  }
  const groups = new Map();
  away.forEach((x, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(x); });

  const trips = [];
  for (const members of groups.values()) {
    const lodgers = members.filter((m) => m.ev.allDay && m.sp.n >= 2);
    const place = (lodgers[0] || members.find((m) => m.g.city) || members[0]).g;
    if (lodgers.length) {
      const departDate = lodgers.reduce((m, x) => (x.sp.start < m ? x.sp.start : m), lodgers[0].sp.start);
      const returnDate = lodgers.reduce((m, x) => (x.sp.end > m ? x.sp.end : m), lodgers[0].sp.end);
      trips.push(mkTrip(place, departDate, returnDate, true));
    } else {
      const dates = new Set();
      members.forEach((m) => eventDates(m.ev).forEach((d) => { if (d >= today && d <= lastDay) dates.add(d); }));
      [...dates].sort().forEach((d) => trips.push(mkTrip(place, d, d, false)));
    }
  }
  return trips;
}

const tripId = (city, date) => `${city.toLowerCase()}|${date}`;

function mkTrip(place, departDate, returnDate, lodging, extra = { source: 'calendar' }) {
  const city = place.city || 'away';
  return { id: tripId(city, departDate), city, region: place.region || '', lat: place.lat, lon: place.lon, departDate, returnDate, lodging, outAt: null, homeAt: null, ...extra };
}

/** `now()` (ms) tells whether today's flight has landed, at the first stop (`outAt`) or back home (`homeAt`). */
export function buildResult(trips, { now = () => Date.now() } = {}) {
  const landed = (at) => at != null && now() >= at;
  const isHome = (t, date) => date === t.returnDate && landed(t.homeAt);
  function dayInfo(date) {
    const arrived = trips.filter((t) => t.lodging && date === t.departDate && !isHome(t, date) && landed(t.outAt)).sort((a, b) => b.outAt - a.outAt)[0];
    if (arrived) return { where: 'away', trip: arrived, flag: 'away' };
    for (const t of trips) {
      if (isHome(t, date)) continue;
      if (t.lodging) {
        if (date === t.returnDate) return { where: 'away', trip: t, flag: t.continues ? 'away' : 'return' };
        if (date > t.departDate && date < t.returnDate) return { where: 'away', trip: t, flag: 'away' };
      } else if (date === t.departDate) return { where: 'away', trip: t, flag: 'daytrip' };
    }
    for (const t of trips) if (t.lodging && date === t.departDate && !isHome(t, date)) return { where: 'home', trip: t, flag: 'depart' };
    return { where: 'home', trip: null, flag: null };
  }
  return { trips, dayInfo, now };
}

export const EMPTY_TRAVEL = buildResult([]);

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
/** A trip typed in settings, as a trip object (or null when incomplete). Same id format as detected trips. */
export function manualTrip(m) {
  if (!m || !m.city || !Number.isFinite(m.lat) || !Number.isFinite(m.lon) || !ISO_DATE.test(m.departDate || '') || !ISO_DATE.test(m.returnDate || '')) return null;
  if (m.returnDate < m.departDate) return null;
  return { ...mkTrip({ city: m.city, region: m.region || '', lat: m.lat, lon: m.lon }, m.departDate, m.returnDate, m.returnDate > m.departDate, { source: 'manual' }), manual: true };
}

/** Adds the manual trip to detected trips (or to none). Detected trips whose dates overlap it give way to it. Idempotent. */
export function withManualTrip(result, manual) {
  const trips = ((result && result.trips) || []).filter((t) => !t.manual);
  const mt = manualTrip(manual);
  const opts = result && result.now ? { now: result.now } : {};
  if (!mt) return result && result.trips && result.trips.some((t) => t.manual) ? buildResult(chained(trips), opts) : result;
  const kept = trips.filter((t) => t.returnDate < mt.departDate || t.departDate > mt.returnDate);
  return buildResult([...chained(kept), mt].sort(byDepart), opts);
}

/** The day you get home from a trip, following on through later stops; null when no way home is known. */
function homeDate(travel, trip) {
  let t = trip;
  const seen = new Set();
  while (t.continues && !seen.has(t)) {
    seen.add(t);
    t = travel.trips.find((x) => x !== t && x.departDate === t.returnDate) || { ...t, continues: false };
  }
  return t.open ? null : t.returnDate;
}

/** The lowercase travel line shown under the hero's date row. */
export function travelLine(travel, today) {
  if (!travel) return null;
  const info = travel.dayInfo(today);
  const t = info.trip;
  const city = t ? t.city.toLowerCase() : '';
  if (info.where === 'away') {
    if (info.flag === 'return') return 'heading home today';
    if (info.flag === 'daytrip') return `day trip to ${city} today`;
    const home = homeDate(travel, t);
    const day = t.departKnown === false ? `in ${city}` : `day ${diffDays(today, t.departDate) + 1} in ${city}`;
    return home ? `${day} · home ${dowShort(home)}, ${fmtMonthDay(home)}` : `in ${city}`;
  }
  if (info.flag === 'depart') {
    const home = homeDate(travel, t);
    return `travel day · ${city} tonight${home ? `, back ${fmtMonthDay(home)}` : ''}`;
  }
  const next = travel.trips.filter((x) => x.departDate > today).sort(byDepart)[0];
  if (next && diffDays(next.departDate, today) <= 14) {
    const c = next.city.toLowerCase();
    if (next.departDate === addDays(today, 1)) return next.lodging ? `${c} trip starts tomorrow` : `day trip to ${c} tomorrow`;
    if (!next.lodging) return `next trip: ${c}, ${fmtMonthDay(next.departDate)} (day trip)`;
    return `next trip: ${c}, ${next.open ? fmtMonthDay(next.departDate) : fmtDateRange(next.departDate, next.returnDate)}`;
  }
  return 'no travel on your calendar for two weeks';
}

/** When you'll be home, for a card corner while away overnight; '' at home, on a day trip or when unknown. */
export function homeLabel(travel, date) {
  const info = travel && travel.dayInfo(date);
  if (!info || info.where !== 'away' || !info.trip.lodging) return '';
  if (info.flag === 'return') return 'heading home';
  const home = homeDate(travel, info.trip);
  if (!home) return '';
  const days = diffDays(home, date);
  if (days <= 0) return 'heading home';
  if (days === 1) return 'home tomorrow';
  return `home ${days <= 6 ? dowLong(home) : fmtMonthDay(home)}`;
}

/** One short line about travel on `date`, or '' (also when that day's flight is in the event list and says it). */
export function travelNote(travel, date) {
  if (!travel) return '';
  const { flag, trip } = travel.dayInfo(date);
  if (trip && !(trip.flightDates || []).includes(date)) {
    const city = trip.city.toLowerCase();
    if (flag === 'depart') return `travel day, ${city} tonight`;
    if (flag === 'return') return 'heading home today';
    if (flag === 'daytrip') return `day trip to ${city} today`;
  }
  const next = travel.trips.find((t) => t.departDate === addDays(date, 1));
  if (!next) return '';
  const city = next.city.toLowerCase();
  return next.lodging ? `${city} trip starts tomorrow` : `day trip to ${city} tomorrow`;
}

export const placeKey = (t) => `${(+t.lat).toFixed(1)},${(+t.lon).toFixed(1)}`;

/** Trips overlapping the 10-day forecast window, limited to the first n distinct places. */
export function tripsToForecast(travel, today, n = 2) {
  const last = addDays(today, 9);
  const places = [];
  const out = [];
  for (const t of travel.trips) {
    if (t.returnDate < today || t.departDate > last) continue;
    const k = placeKey(t);
    if (!places.includes(k)) {
      if (places.length >= n) continue;
      places.push(k);
    }
    out.push(t);
  }
  return out;
}
