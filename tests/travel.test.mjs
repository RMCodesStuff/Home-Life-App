import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { detectTrips, parseFlight, travelLine, travelNote, homeLabel, withManualTrip, tripsToForecast, buildResult, NOT_A_PLACE } from '../js/travel.js';
import { parseAirports } from '../js/airports.js';
import { localizeEvents, yourDay, normalizeEvents } from '../js/calendar.js';
import { haversineMiles } from '../js/geo.js';

// Fictional home near Denver; all places and events are made up.
const HOME = { lat: 39.74, lon: -104.99 };
const PLACES = {
  'pier inn, 1 pier way, santa barbara, ca 93101': { lat: 34.42, lon: -119.7, city: 'Santa Barbara', region: 'California' },
  'state street cafe, santa barbara, ca': { lat: 34.43, lon: -119.69, city: 'Santa Barbara', region: 'California' },
  'riverside hall, laramie, wy': { lat: 41.31, lon: -105.59, city: 'Laramie', region: 'Wyoming' },
  '123 main st, denver, co': { lat: 39.75, lon: -104.98, city: 'Denver', region: 'Colorado' },
};
function fakeGeocoder() {
  const calls = [];
  const geocode = async (text) => { calls.push(text); return PLACES[text.toLowerCase()] || null; };
  return { geocode, calls };
}

const EVENTS = normalizeEvents([
  { id: 'stay', title: 'Stay at Pier Inn', allDay: true, start: '2026-11-22', end: '2026-11-26', location: '1 Pier Way, Santa Barbara, CA 93101'.replace(/^/, 'Pier Inn, ') },
  { id: 'dinner', title: 'Dinner', allDay: false, start: '2026-11-23T19:00:00-07:00', end: '2026-11-23T21:00:00-07:00', location: 'State Street Cafe, Santa Barbara, CA' },
  { id: 'gym', title: 'Gym', allDay: false, start: '2026-11-21T09:00:00-07:00', end: '2026-11-21T10:00:00-07:00', location: '123 Main St, Denver, CO' },
  { id: 'call', title: 'Planning call', allDay: false, start: '2026-11-21T13:00:00-07:00', end: '2026-11-21T13:30:00-07:00', location: 'https://zoom.us/j/000000' },
  { id: 'meet', title: 'Standup', allDay: false, start: '2026-11-21T15:00:00-07:00', end: '2026-11-21T15:15:00-07:00', location: 'meet.google.com/abc-defg-hij' },
  { id: 'fair', title: 'Book fair', allDay: false, start: '2026-11-28T10:00:00-07:00', end: '2026-11-28T15:00:00-07:00', location: 'Riverside Hall, Laramie, WY' },
  { id: 'far', title: 'Far future', allDay: false, start: '2026-12-20T10:00:00-07:00', end: '2026-12-20T11:00:00-07:00', location: 'Riverside Hall, Laramie, WY' },
]);

test('meeting links are not places', () => {
  for (const s of ['https://zoom.us/j/1', 'meet.google.com/x', 'teams.microsoft.com/l/x', 'Webex room', 'Online', 'http://x']) assert.ok(NOT_A_PLACE.test(s), s);
  assert.ok(!NOT_A_PLACE.test('1 Pier Way, Santa Barbara'));
});

test('detects a lodging trip with depart/return flags, a day trip, and ignores local + online events', async () => {
  const { geocode, calls } = fakeGeocoder();
  const t = await detectTrips({ events: EVENTS, home: HOME, today: '2026-11-21', geocode });
  assert.ok(!calls.some((c) => /zoom|meet\.google/.test(c)), 'meeting links are never geocoded');
  assert.ok(!calls.some((c) => /laramie/i.test(c) && calls.indexOf(c) !== calls.lastIndexOf(c)), 'each location geocoded once');
  assert.equal(calls[0], EVENTS[0].location, 'multi-day all-day events are geocoded first');
  assert.equal(t.trips.length, 2);
  const [sb, lar] = t.trips;
  assert.deepEqual({ city: sb.city, depart: sb.departDate, ret: sb.returnDate, lodging: sb.lodging }, { city: 'Santa Barbara', depart: '2026-11-22', ret: '2026-11-26', lodging: true });
  assert.deepEqual({ city: lar.city, depart: lar.departDate, ret: lar.returnDate, lodging: lar.lodging }, { city: 'Laramie', depart: '2026-11-28', ret: '2026-11-28', lodging: false });

  assert.deepEqual(pick(t.dayInfo('2026-11-21')), { where: 'home', flag: null, city: null }); // local gym is not away
  assert.deepEqual(pick(t.dayInfo('2026-11-22')), { where: 'home', flag: 'depart', city: 'Santa Barbara' });
  assert.deepEqual(pick(t.dayInfo('2026-11-23')), { where: 'away', flag: 'away', city: 'Santa Barbara' });
  assert.deepEqual(pick(t.dayInfo('2026-11-25')), { where: 'away', flag: 'away', city: 'Santa Barbara' });
  assert.deepEqual(pick(t.dayInfo('2026-11-26')), { where: 'away', flag: 'return', city: 'Santa Barbara' });
  assert.deepEqual(pick(t.dayInfo('2026-11-27')), { where: 'home', flag: null, city: null });
  assert.deepEqual(pick(t.dayInfo('2026-11-28')), { where: 'away', flag: 'daytrip', city: 'Laramie' });
});
const pick = (i) => ({ where: i.where, flag: i.flag, city: i.trip ? i.trip.city : null });

test('a nearby (< 75 mi) location is not away; events far outside the window are ignored', async () => {
  assert.ok(haversineMiles(HOME, PLACES['123 main st, denver, co']) < 75);
  assert.ok(haversineMiles(HOME, PLACES['riverside hall, laramie, wy']) > 75);
  const { geocode, calls } = fakeGeocoder();
  const t = await detectTrips({ events: EVENTS.filter((e) => ['gym', 'far'].includes(e.id)), home: HOME, today: '2026-11-21', geocode });
  assert.equal(t.trips.length, 0);
  assert.deepEqual(calls, ['123 Main St, Denver, CO']);
});

test('geocoder failures and misses do not throw', async () => {
  const t = await detectTrips({ events: EVENTS, home: HOME, today: '2026-11-21', geocode: async () => { throw new Error('offline'); } });
  assert.equal(t.trips.length, 0);
  const t2 = await detectTrips({ events: EVENTS, home: HOME, today: '2026-11-21', geocode: async () => undefined });
  assert.equal(t2.trips.length, 0);
});

test('travel line wording', async () => {
  const { geocode } = fakeGeocoder();
  const t = await detectTrips({ events: EVENTS, home: HOME, today: '2026-11-21', geocode });
  assert.equal(travelLine(t, '2026-11-21'), 'santa barbara trip starts tomorrow');
  assert.equal(travelLine(t, '2026-11-20'), 'next trip: santa barbara, nov 22–26');
  assert.equal(travelLine(t, '2026-11-22'), 'travel day · santa barbara tonight, back nov 26');
  assert.equal(travelLine(t, '2026-11-23'), 'day 2 in santa barbara · home thu, nov 26');
  assert.equal(travelLine(t, '2026-11-26'), 'heading home today');
  assert.equal(travelLine(t, '2026-11-27'), 'day trip to laramie tomorrow');
  assert.equal(travelLine(t, '2026-11-28'), 'day trip to laramie today');
  assert.equal(travelLine(buildResult([]), '2026-11-21'), 'no travel on your calendar for two weeks');
});

test('trips to forecast: within the 10-day window, max 2 distinct places', async () => {
  const { geocode } = fakeGeocoder();
  const t = await detectTrips({ events: EVENTS, home: HOME, today: '2026-11-21', geocode });
  assert.deepEqual(tripsToForecast(t, '2026-11-21').map((x) => x.city), ['Santa Barbara', 'Laramie']);
  assert.deepEqual(tripsToForecast(t, '2026-11-21', 1).map((x) => x.city), ['Santa Barbara']);
  assert.deepEqual(tripsToForecast(t, '2026-11-29').map((x) => x.city), []);
});

test('localize events + your day view in the location wall clock', () => {
  const denver = -25200; const coast = -28800;
  const ev = localizeEvents(EVENTS, (d) => (d >= '2026-11-23' && d <= '2026-11-26' ? coast : denver));
  const dinner = ev.find((e) => e.id === 'dinner');
  assert.equal(dinner.ls, '2026-11-23T18:00'); // 7pm Denver time is 6pm on the coast
  const stay = ev.find((e) => e.id === 'stay');
  assert.deepEqual(stay.dates, ['2026-11-22', '2026-11-23', '2026-11-24', '2026-11-25']);
  const v = yourDay(ev, '2026-11-21T12:00');
  assert.equal(v.earlier, 1); // the 9am gym
  assert.deepEqual(v.upcoming.map((e) => e.id), ['call', 'meet']);
  assert.equal(v.next.id, 'call');
  assert.deepEqual(v.tomorrow, []); // two left today, so no tomorrow preview
  const v2 = yourDay(ev, '2026-11-21T15:20');
  assert.equal(v2.earlier, 3);
  assert.deepEqual(v2.chips, []);
  const v3 = yourDay(ev, '2026-11-23T08:00');
  assert.deepEqual(v3.chips.map((e) => e.id), ['stay']);
  assert.deepEqual(v3.upcoming.map((e) => e.id), ['dinner']);
});

// ---------------------------------------------------------------- flights
// A second fictional home, in Phoenix. Flight times carry their own offset, like the calendar's.
const PHX = { lat: 33.45, lon: -112.07 };
const AIRPORTS = parseAirports(JSON.parse(readFileSync(new URL('../data/airports.json', import.meta.url), 'utf8')));
const TOWNS = {
  portland: { lat: 45.52, lon: -122.68, city: 'Portland', region: 'Oregon' },
  phoenix: { lat: 33.45, lon: -112.07, city: 'Phoenix', region: 'Arizona' },
  'fern hall, portland, or': { lat: 45.52, lon: -122.66, city: 'Portland', region: 'Oregon' },
  'moss hotel, portland, or': { lat: 45.53, lon: -122.67, city: 'Portland', region: 'Oregon' },
  'quay house, astoria, or': { lat: 46.19, lon: -123.83, city: 'Astoria', region: 'Oregon' },
};
const TODAY = '2026-12-10';
const geo = async (text) => TOWNS[String(text).toLowerCase()] || null;
const at = (s) => `${s}:00-07:00`;
const flight = (title, location, from, to, id = `${title} ${from}`) => ({ id, title, location, allDay: false, start: at(from), end: at(to) });
const stay = (title, location, start, end) => ({ id: title, title, location, allDay: true, start, end });
const out = (date, t = ['09:00', '11:45']) => flight('Flight to Portland (UA 1111)', 'Phoenix PHX', `${date}T${t[0]}`, `${date}T${t[1]}`);
const back = (date, t = ['15:00', '18:30']) => flight('Flight to Phoenix (UA 2222)', 'Portland PDX', `${date}T${t[0]}`, `${date}T${t[1]}`);
const detect = (events, opts = {}) => detectTrips({ events: normalizeEvents(events), home: PHX, today: TODAY, geocode: geo, airports: async () => AIRPORTS, now: () => Date.parse(at(`${TODAY}T06:00`)), ...opts });
const clock = (s) => ({ now: () => Date.parse(at(s)) });
const brief = (t) => [t.city, t.departDate, t.returnDate];

test('parseFlight reads Google flights and code pairs', () => {
  assert.deepEqual(parseFlight(out('2026-12-12')), { toText: 'Portland', toCode: '', fromCode: 'PHX', fromText: 'Phoenix' });
  assert.deepEqual(parseFlight({ title: '✈️ Flight to Portland', location: 'PHX' }), { toText: 'Portland', toCode: '', fromCode: 'PHX', fromText: '' });
  assert.deepEqual(parseFlight({ title: 'Flight to Portland', location: '' }), { toText: 'Portland', toCode: '', fromCode: '', fromText: '' });
  for (const title of ['Flight PHX-PDX', 'fly PHX → PDX', '✈ PHX – PDX', 'UA 1111 PHX to PDX', 'B6 12 PHX/PDX', 'PHX>PDX flight']) {
    assert.deepEqual(parseFlight({ title }), { toText: '', toCode: 'PDX', fromCode: 'PHX', fromText: '' }, title);
  }
  assert.equal(parseFlight({ title: 'Flight', location: 'PHX-PDX' }).toCode, 'PDX');
  for (const title of ['flight of beer tasting', 'Flight school open house', 'Fly fishing with Sam', 'PHX-PDX carpool', 'Dinner']) assert.equal(parseFlight({ title, location: '' }), null, title);
  assert.equal(parseFlight({ ...out('2026-12-12'), allDay: true }), null);
});

test('a Google round trip is one trip, with its landing times', async () => {
  const r = await detect([out('2026-12-12'), back('2026-12-15')]);
  assert.equal(r.trips.length, 1);
  const t = r.trips[0];
  assert.deepEqual([t.id, t.city, t.region, t.departDate, t.returnDate, t.lodging, t.source], ['portland|2026-12-12', 'Portland', 'Oregon', '2026-12-12', '2026-12-15', true, 'flight']);
  assert.equal(t.outAt, Date.parse(at('2026-12-12T11:45')));
  assert.equal(t.homeAt, Date.parse(at('2026-12-15T18:30')));
  assert.ok(t.departKnown !== false && !t.open && !t.continues);
  assert.deepEqual([r.dayInfo('2026-12-12').flag, r.dayInfo('2026-12-13').flag, r.dayInfo('2026-12-15').flag, r.dayInfo('2026-12-16').where], ['depart', 'away', 'return', 'home']);
  assert.equal(travelLine(r, '2026-12-13'), 'day 2 in portland · home tue, dec 15');
});

test('departure and return days change when the flight lands', async () => {
  const events = [out('2026-12-12'), back('2026-12-15')];
  const day = async (now, date) => { const i = (await detect(events, clock(now))).dayInfo(date); return [i.where, i.flag]; };
  assert.deepEqual(await day('2026-12-12T11:44', '2026-12-12'), ['home', 'depart']);
  assert.deepEqual(await day('2026-12-12T11:45', '2026-12-12'), ['away', 'away']);
  assert.deepEqual(await day('2026-12-15T18:29', '2026-12-15'), ['away', 'return']);
  assert.deepEqual(await day('2026-12-15T18:30', '2026-12-15'), ['home', null]);
});

test('only the flight home is left: you are away now', async () => {
  for (const [date, label] of [[TODAY, 'heading home'], ['2026-12-11', 'home tomorrow'], ['2026-12-14', 'home monday'], ['2026-12-19', 'home dec 19']]) {
    const r = await detect([back(date)]);
    const [t] = r.trips;
    assert.deepEqual([...brief(t), t.id, t.departKnown, t.outAt, t.region], ['Portland', '2026-12-08', date, `portland|${date}`, false, null, 'Oregon'], date);
    assert.equal(r.dayInfo(TODAY).where, 'away');
    assert.equal(homeLabel(r, TODAY), label);
  }
  assert.equal(travelLine(await detect([back('2026-12-14')]), TODAY), 'in portland · home mon, dec 14');
  assert.equal(travelLine(await detect([back(TODAY)]), TODAY), 'heading home today');
  assert.deepEqual((await detect([back('2026-12-22')])).trips, [], 'more than 10 days out, the start is unknown');
});

test('no flight home: the trip is open and claims no date', async () => {
  const r = await detect([out('2026-12-09')]);
  const [t] = r.trips;
  assert.deepEqual([...brief(t), t.open, t.homeAt], ['Portland', '2026-12-09', '2026-12-24', true, null]);
  assert.equal(travelLine(r, TODAY), 'in portland');
  assert.equal(homeLabel(r, TODAY), '');
  const soon = await detect([out('2026-12-14')]);
  assert.equal(travelLine(soon, TODAY), 'next trip: portland, dec 14');
  assert.equal(travelLine(soon, '2026-12-14'), 'travel day · portland tonight');
});

test('connections both ways are not stops', async () => {
  const r = await detect([
    flight('Flight to Denver (UA 1)', 'Phoenix PHX', '2026-12-12T07:00', '2026-12-12T09:00'),
    flight('Flight to Portland (UA 2)', 'Denver DEN', '2026-12-12T10:00', '2026-12-12T12:00'),
    flight('Flight to Denver (UA 3)', 'Portland PDX', '2026-12-15T10:00', '2026-12-15T13:00'),
    flight('Flight to Phoenix (UA 4)', 'Denver DEN', '2026-12-15T15:00', '2026-12-15T17:00'),
  ]);
  assert.deepEqual(r.trips.map(brief), [['Portland', '2026-12-12', '2026-12-15']]);
  assert.equal(r.trips[0].outAt, Date.parse(at('2026-12-12T12:00')));
  assert.equal(r.trips[0].homeAt, Date.parse(at('2026-12-15T17:00')));
});

test('there and back on one date is a day trip, with or without a change of planes', async () => {
  for (const events of [
    [out(TODAY, ['06:00', '08:30']), back(TODAY, ['20:00', '22:30'])],
    [out(TODAY, ['06:00', '08:30']), back(TODAY, ['12:00', '14:30'])],
    [
      flight('Flight to Denver (UA 1)', 'Phoenix PHX', `${TODAY}T05:00`, `${TODAY}T06:00`),
      flight('Flight to Portland (UA 2)', 'Denver DEN', `${TODAY}T07:00`, `${TODAY}T09:00`),
      back(TODAY, ['17:00', '19:30']),
    ],
  ]) {
    const r = await detect(events);
    assert.deepEqual(r.trips.map((t) => [...brief(t), t.lodging]), [['Portland', TODAY, TODAY, false]]);
    assert.equal(r.dayInfo(TODAY).flag, 'daytrip');
  }
  const done = await detect([out(TODAY), back(TODAY)], clock(`${TODAY}T23:00`));
  assert.deepEqual(done.dayInfo(TODAY), { where: 'home', trip: null, flag: null });
});

test('two cities share the change day', async () => {
  const events = [
    out('2026-12-12'),
    flight('Flight to Seattle (AS 3)', 'Portland PDX', '2026-12-14T10:00', '2026-12-14T11:00'),
    flight('Flight to Phoenix (AS 4)', 'Seattle SEA', '2026-12-16T10:00', '2026-12-16T13:00'),
  ];
  const r = await detect(events);
  assert.deepEqual(r.trips.map(brief), [['Portland', '2026-12-12', '2026-12-14'], ['Seattle', '2026-12-14', '2026-12-16']]);
  const [p, s] = r.trips;
  assert.deepEqual([p.continues, p.homeAt, s.continues], [true, null, undefined]);
  assert.deepEqual([r.dayInfo('2026-12-14').trip.city, r.dayInfo('2026-12-14').flag], ['Portland', 'away']);
  const landed = await detect(events, clock('2026-12-14T11:00'));
  assert.equal(landed.dayInfo('2026-12-14').trip.city, 'Seattle');
  assert.equal(travelLine(r, '2026-12-13'), 'day 2 in portland · home wed, dec 16');
  assert.equal(homeLabel(r, '2026-12-13'), 'home wednesday');
});

test('a red-eye home returns on the day you leave', async () => {
  const r = await detect([out('2026-12-12'), flight('Flight to Phoenix', 'Portland PDX', '2026-12-15T23:00', '2026-12-16T05:00')], clock('2026-12-15T23:30'));
  assert.equal(r.trips[0].returnDate, '2026-12-15');
  assert.equal(r.dayInfo('2026-12-15').flag, 'return');
  assert.equal(r.dayInfo('2026-12-16').where, 'home');
});

test('the return flight settles which Portland, the departure country which San Jose', async () => {
  const maine = await detect([out('2026-12-12'), flight('Flight to Phoenix', 'Portland PWM', '2026-12-15T10:00', '2026-12-15T16:00')]);
  assert.deepEqual([maine.trips[0].region, maine.trips[0].lon], ['Maine', -70.309]);
  const sj = await detect([flight('Flight to San Jose', 'Phoenix PHX', '2026-12-12T09:00', '2026-12-12T11:00')]);
  assert.equal(sj.trips[0].region, 'California');
});

test('the same flight on two calendars counts once', async () => {
  const r = await detect([out('2026-12-12'), flight('PHX-PDX flight', '', '2026-12-12T09:00', '2026-12-12T11:45'), back('2026-12-15'), back('2026-12-15')]);
  assert.deepEqual(r.trips.map(brief), [['Portland', '2026-12-12', '2026-12-15']]);
});

test('a hotel stay and its flights are one trip; a museum inside it is not a day trip', async () => {
  const r = await detect([
    out('2026-12-12'), back('2026-12-15'),
    stay('Stay at Moss Hotel', 'Moss Hotel, Portland, OR', '2026-12-12', '2026-12-16'),
    flight('Museum', 'Fern Hall, Portland, OR', '2026-12-13T10:00', '2026-12-13T12:00'),
  ]);
  assert.equal(r.trips.length, 1);
  const [t] = r.trips;
  assert.deepEqual([...brief(t), t.lat, t.source], ['Portland', '2026-12-12', '2026-12-16', 45.53, 'flight']);
  assert.ok(t.outAt && t.homeAt);
  const homeward = await detect([back('2026-12-14'), stay('Stay at Moss Hotel', 'Moss Hotel, Portland, OR', '2026-12-05', '2026-12-14')]);
  assert.deepEqual([...brief(homeward.trips[0]), homeward.trips[0].departKnown], ['Portland', '2026-12-05', '2026-12-14', undefined]);
  const open = await detect([out('2026-12-09'), stay('Stay at Moss Hotel', 'Moss Hotel, Portland, OR', '2026-12-09', '2026-12-13')]);
  assert.deepEqual([open.trips[0].returnDate, open.trips[0].open], ['2026-12-13', undefined]);
});

test('two stays on one flown trip are chained and stretched to the flights', async () => {
  const r = await detect([
    out('2026-12-12'), back('2026-12-18'),
    stay('Stay at Moss Hotel', 'Moss Hotel, Portland, OR', '2026-12-13', '2026-12-15'),
    stay('Stay at Quay House', 'Quay House, Astoria, OR', '2026-12-15', '2026-12-17'),
  ]);
  assert.deepEqual(r.trips.map((t) => [...brief(t), !!t.continues, !!t.outAt, !!t.homeAt]), [['Portland', '2026-12-12', '2026-12-15', true, true, false], ['Astoria', '2026-12-15', '2026-12-18', false, false, true]]);
});

test('a hidden trip stays hidden, by id or by city and end date', async () => {
  const events = [out('2026-12-12'), back('2026-12-15'), flight('Museum', 'Fern Hall, Portland, OR', '2026-12-13T10:00', '2026-12-13T12:00')];
  for (const entry of [{ id: 'portland|2026-12-12', city: 'x', until: '2026-12-15' }, { id: 'other', city: 'PORTLAND', until: '2026-12-15' }]) {
    assert.deepEqual((await detect(events, { ignore: [entry] })).trips, [], entry.id);
  }
  assert.equal((await detect(events, { ignore: [{ id: 'other', city: 'Portland', until: '2026-12-14' }] })).trips.length, 1);
});

test('code pairs make a trip; false friends do not', async () => {
  const pairs = await detect([flight('Flight PHX-PDX', '', '2026-12-12T09:00', '2026-12-12T11:45'), flight('UA 2 PDX → PHX', '', '2026-12-15T09:00', '2026-12-15T12:00')]);
  assert.deepEqual(pairs.trips.map(brief), [['Portland', '2026-12-12', '2026-12-15']]);
  let loads = 0;
  const none = await detect([
    flight('flight of beer tasting', '', '2026-12-12T17:00', '2026-12-12T18:00'),
    flight('Fly fishing with Sam', '', '2026-12-13T07:00', '2026-12-13T09:00'),
    flight('Flight to quality seminar', '', '2026-12-14T07:00', '2026-12-14T09:00'),
  ], { airports: async () => { loads += 1; return AIRPORTS; } });
  assert.deepEqual(none.trips, []);
  assert.equal(loads, 1);
  await detect([flight('Dinner', '', '2026-12-12T17:00', '2026-12-12T18:00')], { airports: async () => { throw new Error('should not load'); } });
});

test('without the airport list the geocoder places the flights', async () => {
  for (const airports of [async () => [], async () => { throw new Error('offline'); }]) {
    const r = await detect([out('2026-12-12'), back('2026-12-15')], { airports });
    assert.deepEqual(r.trips.map(brief), [['Portland', '2026-12-12', '2026-12-15']]);
  }
  assert.deepEqual((await detect([out('2026-12-12')], { geocode: async () => undefined, airports: async () => [] })).trips, []);
});

test('travel notes speak only when the list does not already', async () => {
  const r = await detect([out('2026-12-12'), back('2026-12-15')]);
  assert.equal(travelNote(r, '2026-12-11'), 'portland trip starts tomorrow');
  assert.deepEqual(['2026-12-10', '2026-12-12', '2026-12-13', '2026-12-15'].map((d) => travelNote(r, d)), ['', '', '', '']);
  const hotel = await detect([stay('Stay', 'Moss Hotel, Portland, OR', '2026-12-12', '2026-12-15'), flight('Fair', 'Quay House, Astoria, OR', '2026-12-20T10:00', '2026-12-20T11:00')]);
  assert.equal(travelNote(hotel, '2026-12-12'), 'travel day, portland tonight');
  assert.equal(travelNote(hotel, '2026-12-15'), 'heading home today');
  assert.equal(travelNote(hotel, '2026-12-19'), 'day trip to astoria tomorrow');
  assert.equal(travelNote(hotel, '2026-12-20'), 'day trip to astoria today');
  assert.equal(travelNote(null, TODAY), '');
  assert.equal(homeLabel(hotel, '2026-12-12'), '', 'still at home on the way out');
  assert.equal(homeLabel(hotel, '2026-12-20'), '', 'day trips have no label');
  assert.equal(homeLabel(null, TODAY), '');
});

test('a typed trip still wins, and the clock carries over', async () => {
  const r = await detect([
    out('2026-12-12'),
    flight('Flight to Seattle (AS 3)', 'Portland PDX', '2026-12-14T10:00', '2026-12-14T11:00'),
    flight('Flight to Phoenix (AS 4)', 'Seattle SEA', '2026-12-16T10:00', '2026-12-16T13:00'),
  ]);
  const merged = withManualTrip(r, { city: 'Astoria', lat: 46.19, lon: -123.83, departDate: '2026-12-15', returnDate: '2026-12-17' });
  assert.deepEqual(merged.trips.map((t) => [t.city, t.source, !!t.continues]), [['Portland', 'flight', false], ['Astoria', 'manual', false]]);
  assert.equal(merged.now, r.now);
  assert.equal(merged.dayInfo('2026-12-14').flag, 'return');
});

test('a flight title that names the state keeps the city short', async () => {
  const trips = await detectTrips({
    events: [{ id: 'f', title: 'Flight to Portland, Oregon (UA 1111)', location: 'Phoenix PHX', calendar: 'x', allDay: false, start: '2026-12-16T09:00:00-07:00', end: '2026-12-16T11:00:00-08:00' }],
    home: { lat: 33.45, lon: -112.07 }, today: '2026-12-15', geocode: async () => null, now: () => Date.parse('2026-12-15T09:00:00-07:00'),
    airports: async () => [
      { code: 'PHX', city: 'Phoenix', state: 'AZ', country: 'US', lat: 33.435, lon: -112.006, large: true },
      { code: 'PDX', city: 'Portland', state: 'OR', country: 'US', lat: 45.589, lon: -122.598, large: true },
    ],
  });
  assert.equal(trips.trips[0].city, 'Portland');
});
