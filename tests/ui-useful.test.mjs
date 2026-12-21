// v11: countdowns, the week's plans, and the "finish setting up" card. All fictional.
import test from 'node:test';
import assert from 'node:assert/strict';
import { countdowns, easter, holidays } from '../js/countdowns.js';
import { setupIssues, visibleIssues, activeDismissals, setupCardHTML, setupHeading, SETUP_DISMISS_MS } from '../js/setupcheck.js';
import { weekPlans, weekPlansHTML } from '../js/render.js';
import { ui } from '../js/uistate.js';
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
  assert.deepEqual(l.map((x) => x.text), ['christmas eve · 3 days', 'christmas · 4 days', 'new year · 11 days']);
  assert.equal(countdowns({ today: '2026-12-25' })[0].text, 'christmas · today');
  assert.equal(countdowns({ today: '2026-12-24' })[0].text, 'christmas eve · today');
  assert.equal(countdowns({ today: '2026-12-24' })[1].text, 'christmas · tomorrow');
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
  assert.deepEqual(l.map((x) => x.text), ["sam's birthday · tomorrow", 'christmas eve · 3 days', 'trip to denver · 3 days', 'christmas · 4 days', 'new year · 11 days']);
  assert.equal(countdowns({ today: '2026-12-21', birthdays: { ok: false, error: 'x' } }).length, 3);
  assert.equal(countdowns({ today: 'bad' }).length, 0);
});

test('settings defaults: countdowns and setup reminders are on', () => {
  const s = normalizeSettings({});
  assert.equal(s.show.countdowns, true);
  assert.equal(s.show.setup, true);
});

// ---------- setup issues ----------
const healthy = () => ({
  hasCalendarUrl: true, calError: null, calFails: 0, today: '2026-12-21', show: normalizeSettings({}).show,
  bridge: { version: 3, inbox: { ok: true, waiting: [], packages: [] }, birthdays: { ok: true, upcoming: [] }, briefing: { ok: true, forDate: '2026-12-21', data: {} } },
  mealStatus: { connected: true }, rackStatus: { connected: true }, hasRackData: true,
});
const ids = (o) => setupIssues(o).map((i) => i.id);

test('setup: healthy and not-yet-loaded states have nothing to say', () => {
  assert.deepEqual(setupIssues(healthy()), []);
  assert.deepEqual(setupIssues({}).map((i) => i.id), ['cal-none']);
  assert.deepEqual(ids({ ...healthy(), bridge: null, mealStatus: null, rackStatus: null }), []);
});
test('setup: calendar not set up', () => {
  const [i] = setupIssues({ ...healthy(), hasCalendarUrl: false, bridge: null });
  assert.equal(i.id, 'cal-none');
  assert.deepEqual(i.button, { label: 'connect', section: 'calendar' });
});
test('setup: unauthorized points to other devices', () => {
  const [i] = setupIssues({ ...healthy(), calError: { kind: 'unauthorized' } });
  assert.equal(i.id, 'cal-key');
  assert.match(i.text, /private key doesn't match/);
  assert.match(i.text, /other devices → show qr code/);
  assert.equal(i.button.section, 'devices');
});
test('setup: timeouts count only after two failed refreshes', () => {
  assert.deepEqual(ids({ ...healthy(), calError: { kind: 'timeout' }, calFails: 1 }), []);
  assert.deepEqual(ids({ ...healthy(), calError: { kind: 'timeout' }, calFails: 2 }), ['cal-slow']);
  assert.deepEqual(ids({ ...healthy(), calError: { kind: 'network' }, calFails: 3 }), ['cal-slow']);
  assert.deepEqual(ids({ ...healthy(), calError: { kind: 'http', status: 404 } }), ['cal-link']);
});
test('setup: outdated script', () => {
  const o = healthy(); o.bridge = { ...o.bridge, version: 2 };
  assert.deepEqual(ids(o), ['cal-update']);
  assert.equal(setupIssues(o)[0].button.section, 'calendar');
});
test('setup: gmail and birthdays errors, but not when switched off or disabled', () => {
  const o = healthy();
  o.bridge = { ...o.bridge, inbox: { ok: false, error: 'accessNotConfigured' }, birthdays: { ok: false, error: 'people api off' } };
  assert.deepEqual(ids(o), ['gmail', 'birthdays']);
  assert.match(setupIssues(o)[0].text, /gmail api service, run doGet, then deploy a new version/);
  assert.match(setupIssues(o)[1].text, /people api service/);
  assert.deepEqual(ids({ ...o, show: { ...o.show, inbox: false, birthdays: false } }), []);
  o.bridge = { ...o.bridge, inbox: { ok: false, error: 'disabled' }, birthdays: { ok: false, error: 'disabled' } };
  assert.deepEqual(ids(o), []);
});
test('setup: meal plan and rack timer', () => {
  const nc = { connected: false, kind: 'not-connected' };
  assert.deepEqual(ids({ ...healthy(), mealStatus: nc }), ['meals']);
  assert.deepEqual(ids({ ...healthy(), rackStatus: nc, hasRackData: false }), ['workout']);
  assert.deepEqual(ids({ ...healthy(), rackStatus: nc, hasRackData: true }), []); // the timer on this device already shares its plan
  assert.deepEqual(ids({ ...healthy(), mealStatus: { connected: false, kind: 'network' } }), []);
  const off = { ...healthy().show, dinner: false, workout: false };
  assert.deepEqual(ids({ ...healthy(), show: off, mealStatus: nc, rackStatus: nc, hasRackData: false }), []);
});
test('setup: morning rundown missing, with no button', () => {
  const o = healthy();
  o.bridge = { ...o.bridge, briefing: { ok: false, error: 'not_found' } };
  const [i] = setupIssues(o);
  assert.equal(i.id, 'rundown'); assert.equal(i.button, null);
  assert.match(i.text, /ask claude to set up the home life morning rundown/);
  o.bridge = { ...o.bridge, briefing: { ok: true, forDate: '2026-12-20', data: {} } }; // yesterday's is fine
  assert.deepEqual(ids(o), []);
  o.bridge = { ...o.bridge, briefing: { ok: true, forDate: '2026-12-18', data: {} } };
  assert.deepEqual(ids(o), ['rundown']);
  o.bridge = { ...o.bridge, briefing: { ok: false, error: 'disabled' } };
  assert.deepEqual(ids(o), []);
  assert.deepEqual(ids({ ...o, bridge: { ...o.bridge, briefing: { ok: false, error: 'not_found' } }, show: { ...o.show, rundown: false } }), []);
});
test('setup: a failing calendar hides the stale bridge items', () => {
  const o = healthy(); o.bridge = { ...o.bridge, version: 2 };
  assert.deepEqual(ids({ ...o, calError: { kind: 'unauthorized' } }), ['cal-key']);
});
test('setup: dismissals last 14 days and the card markup', () => {
  const now = Date.parse('2026-12-21T12:00:00Z');
  const issues = [{ id: 'a', text: 'one', button: { label: 'go', section: 'calendar' } }, { id: 'b', text: 'two', button: null }];
  assert.equal(visibleIssues(issues, { a: now - 1000 }, now).length, 1);
  assert.equal(visibleIssues(issues, { a: now - SETUP_DISMISS_MS - 1 }, now).length, 2);
  assert.deepEqual(activeDismissals({ a: 'x', b: now }, now), { b: now });
  assert.equal(setupCardHTML([]), '');
  const html = setupCardHTML(issues);
  assert.match(html, /finish setting up · 2 things/);
  assert.equal(setupHeading(1), 'finish setting up · 1 thing');
  assert.equal((html.match(/data-action="setup-dismiss"/g) || []).length, 2);
  assert.equal((html.match(/data-action="setup-open"/g) || []).length, 1);
});

// ---------- week plans ----------
const ev = (id, title, ls, le, extra = {}) => ({ id, title, calendar: '', allDay: false, date: ls.slice(0, 10), dates: [ls.slice(0, 10)], ls, le, start: ls, end: le, location: '', ...extra });
const ad = (id, title, a, b) => ({ id, title, calendar: '', allDay: true, date: a, dates: [a, b], ls: `${a}T00:00`, le: `${b}T00:00`, start: a, end: b, location: '' });
const NOW = '2027-03-02T10:00';
test('week plans: two timed events, trimmed and lowercase; free days show nothing', () => {
  const events = [ev('1', 'Dentist', '2027-03-03T09:00', '2027-03-03T10:00'), ev('2', 'Dinner with Sam and the whole extended family', '2027-03-03T17:00', '2027-03-03T19:00')];
  const html = weekPlansHTML(events, '2027-03-03', NOW);
  assert.match(html, /9am dentist/);
  assert.match(html, /5pm dinner with sam and the who…/);
  assert.doesNotMatch(html, /<details/);
  assert.equal(weekPlansHTML(events, '2027-03-04', NOW), '');
  assert.equal(weekPlansHTML([], '2027-03-03', NOW), '');
});
test('week plans: more than two expand; open days are remembered', () => {
  const events = [1, 2, 3, 4].map((n) => ev(String(n), `Thing ${n}`, `2027-03-03T${8 + n}:00`, `2027-03-03T${9 + n}:00`));
  ui.wk.clear();
  let html = weekPlansHTML(events, '2027-03-03', NOW);
  assert.match(html, /<details class="wp-more" data-date="2027-03-03">/);
  assert.match(html, /\+2 more/);
  assert.equal((html.match(/<li>/g) || []).length, 4);
  ui.wk.add('2027-03-03');
  html = weekPlansHTML(events, '2027-03-03', NOW);
  assert.match(html, /<details class="wp-more" data-date="2027-03-03" open>/);
  ui.wk.clear();
});
test('week plans: all-day tag shows the first one only; today skips events that ended', () => {
  const events = [ad('a', 'Stay at Harbor Lane Inn', '2027-03-03', '2027-03-05'), ad('b', 'Other', '2027-03-03', '2027-03-04'), ev('c', 'Early thing', '2027-03-02T08:00', '2027-03-02T09:00'), ev('d', 'Later thing', '2027-03-02T15:00', '2027-03-02T16:00')];
  const h = weekPlansHTML(events, '2027-03-03', NOW);
  assert.match(h, /all day · stay at harbor lane inn/);
  assert.doesNotMatch(h, /other/);
  const today = weekPlans(events, '2027-03-02', NOW);
  assert.deepEqual(today.timed.map((e) => e.id), ['d']);
});
test('week plans: events are html-escaped', () => {
  const html = weekPlansHTML([ev('1', '<b>x</b> & y', '2027-03-03T09:00', '2027-03-03T10:00')], '2027-03-03', NOW);
  assert.doesNotMatch(html, /<b>x/);
  assert.match(html, /&lt;b&gt;x/);
});
test('localized events feed the week', () => {
  const evs = localizeEvents([{ id: '1', title: 'Yoga', calendar: '', allDay: false, start: '2027-03-03T16:00:00Z', end: '2027-03-03T17:00:00Z', location: '', myStatus: '' }], () => -25200);
  assert.match(weekPlansHTML(evs, '2027-03-03', NOW), /9am yoga/);
});
