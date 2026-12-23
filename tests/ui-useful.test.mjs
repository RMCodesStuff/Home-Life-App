// v11: countdowns, the week's plans, and the "finish setting up" card. All fictional.
import test from 'node:test';
import assert from 'node:assert/strict';
import { countdowns, easter, holidays } from '../js/countdowns.js';
import { weekPlans } from '../js/render.js';
import { normalizeSettings } from '../js/store.js';
import { localizeEvents } from '../js/calendar.js';

const find = (list, label) => list.find((x) => x.label === label);

test('easter dates', () => {
  assert.equal(easter(2025), '2025-04-20');
  assert.equal(easter(2026), '2026-04-05');
  assert.equal(easter(2027), '2027-03-28');
  assert.equal(easter(2028), '2028-04-16');
});

test('holidays: thanksgiving, memorial day, mother\'s day, labor day', () => {
  const h = (y, k) => holidays(y).find((x) => x.key === k).date;
  assert.equal(h(2026, 'thanksgiving'), '2026-11-26');
  assert.equal(h(2027, 'memorial'), '2027-05-31');
  assert.equal(h(2027, 'mothers'), '2027-05-09');
  assert.equal(h(2026, 'labor'), '2026-09-07');
});

test('countdowns: soonest first, today/tomorrow words, max 3', () => {
  const l = countdowns({ today: '2026-12-21' });
  assert.deepEqual(l.map((x) => x.text), ['christmas in 4 days', 'new year in 11 days']);
  assert.equal(countdowns({ today: '2026-12-25' })[0].text, 'christmas today');
  assert.equal(countdowns({ today: '2026-12-24' })[0].text, 'christmas tomorrow'); // christmas eve is not counted down
});

test('countdowns: 60-day window and year rollover', () => {
  const l = countdowns({ today: '2026-10-01', max: 20 });
  assert.ok(l.every((x) => x.days <= 60));
  assert.ok(find(l, 'thanksgiving') && !find(l, 'new year'));
  assert.equal(find(countdowns({ today: '2026-12-21', max: 20 }), 'new year').date, '2027-01-01');
  assert.equal(countdowns({ today: '2026-06-10', max: 20 }).some((x) => x.label === 'christmas'), false);
});

test('countdowns: trips and birthdays join, sorted, deduped', () => {
  const l = countdowns({
    today: '2026-12-21',
    trips: [{ city: 'Denver', departDate: '2026-12-24' }, { city: 'Denver', departDate: '2026-12-24' }, { city: 'Oldtown', departDate: '2026-12-01' }],
    birthdays: { ok: true, upcoming: [{ name: 'Sam Rivera', date: '2026-12-22' }, { name: 'Sam Rivera', date: '2026-12-22' }, { name: 'Far Away', date: '2027-05-01' }] },
    max: 10,
  });
  assert.deepEqual(l.map((x) => x.text), ["sam's birthday tomorrow", 'trip to denver in 3 days', 'christmas in 4 days', 'new year in 11 days']);
  assert.equal(countdowns({ today: '2026-12-21', birthdays: { ok: false, error: 'x' } }).length, 2);
  assert.equal(countdowns({ today: 'bad' }).length, 0);
});

test('settings defaults: countdowns are on', () => {
  const s = normalizeSettings({});
  assert.equal(s.show.countdowns, true);
});

// ---------- week plans ----------
const ev = (id, title, ls, le, extra = {}) => ({ id, title, calendar: '', allDay: false, date: ls.slice(0, 10), dates: [ls.slice(0, 10)], ls, le, start: ls, end: le, location: '', ...extra });
const ad = (id, title, a, b) => ({ id, title, calendar: '', allDay: true, date: a, dates: [a, b], ls: `${a}T00:00`, le: `${b}T00:00`, start: a, end: b, location: '' });
const NOW = '2027-03-02T10:00';
test('week plans: timed events in order, the first all-day one, today without what ended', () => {
  const events = [ad('a', 'Stay at Harbor Lane Inn', '2027-03-03', '2027-03-05'), ad('b', 'Other', '2027-03-03', '2027-03-04'),
    ev('c', 'Early thing', '2027-03-02T08:00', '2027-03-02T09:00'), ev('d', 'Later thing', '2027-03-02T15:00', '2027-03-02T16:00')];
  assert.equal(weekPlans(events, '2027-03-03', NOW).allDay.id, 'a');
  assert.deepEqual(weekPlans(events, '2027-03-02', NOW).timed.map((e) => e.id), ['d']);
  assert.deepEqual(weekPlans([], '2027-03-03', NOW), { timed: [], allDay: null });
});
test('localized events feed the week', () => {
  const evs = localizeEvents([{ id: '1', title: 'Yoga', calendar: '', allDay: false, start: '2027-03-03T16:00:00Z', end: '2027-03-03T17:00:00Z', location: '', myStatus: '' }], () => -25200);
  assert.deepEqual(weekPlans(evs, '2027-03-03', NOW).timed.map((e) => e.ls), ['2027-03-03T09:00']);
});
