// The today and week pages: what folds open, the rundown rows, the trip plan card and the small layout rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ui, isOpen, todoDefaultOpen } from '../js/uistate.js';
import { normalizePlan, composePlan } from '../js/plan.js';
import { planCardHTML, planSheetHTML } from '../js/planui.js';
import { rundownRows, rundownHTML, hourSteps, placeBreaks, nextStart, unwrapAlert, stripHTML } from '../js/render.js';
import { normalize } from '../js/weather.js';
import { buildResult } from '../js/travel.js';

const raw = JSON.parse(fs.readFileSync(new URL('./fixtures/forecast.json', import.meta.url), 'utf8'));
const reset = () => ui.open.clear();
const at = (iso) => Date.parse(iso);
const sat = (hhmm) => at(`2027-03-06T${hhmm}:00-07:00`);
const mk = (n = 3) => normalizePlan({
  v: 1, kind: 'home-life-plan', id: 'starfall-2027', title: 'starfall park weekend', tz: 'America/Denver', source: 'https://example.com/our-plan',
  days: [{
    date: '2027-03-06', title: 'starfall park', hours: '9am to 9pm',
    items: [
      { id: 'a', time: '09:00', title: 'gates open', where: 'main gate', who: 'everyone', note: 'be early', family: 'Robin meets us', tags: ['phone'], rides: ['comet coaster'] },
      { id: 'b', time: '10:00', title: 'teacups', where: 'fantasy lane', who: 'kids', note: 'quick one', tags: ['food'], rides: ['teacups'] },
      { id: 'c', time: '11:00', title: 'plain stop' },
    ],
  }, { date: '2027-03-07', title: 'water park', items: [{ id: 'd', time: '10:00', title: 'wave pool' }] }],
  checklist: Array.from({ length: n }, (_, i) => ({ id: `t${i}`, text: `task ${i}`, due: '2027-03-06' })),
});
const WAITS = [{ name: 'Comet Coaster', minutes: 30 }, { name: 'Teacups', minutes: 5 }];

test('what starts open, and a tap wins', () => {
  reset();
  assert.equal(isOpen('x'), false);
  assert.equal(isOpen('x', true), true);
  ui.open.set('x', false);
  assert.equal(isOpen('x', true), false);
  assert.equal(todoDefaultOpen({ count: 3, status: 'during', mode: 'today' }), true);
  assert.equal(todoDefaultOpen({ count: 4, status: 'during', mode: 'today' }), false);
  assert.equal(todoDefaultOpen({ count: 6, status: 'before', mode: 'today' }), true);
  assert.equal(todoDefaultOpen({ count: 6, mode: 'soon' }), true);
  reset();
});

test('plan card: the current stop is marked and open, waits and tags are one muted line', () => {
  reset();
  const html = planCardHTML(composePlan(mk(), { nowMs: sat('10:05'), waits: WAITS }));
  const row = html.split('<li ').find((x) => x.includes('data-plan-item="b"'));
  assert.match(row, /<span class="tm">now<\/span>/);
  assert.match(row, /aria-expanded="true"/);
  assert.match(row, /Teacups 5 min/);
  assert.match(row, /fantasy lane/);
  ui.open.set('row:b', false);
  assert.doesNotMatch(planCardHTML(composePlan(mk(), { nowMs: sat('10:05') })), /fantasy lane/);
  assert.match(html, /1 earlier/);
  assert.match(html, /data-action="open-plan"/);
  reset();
});

test('plan card: the to-do fold follows the open rule and is remembered', () => {
  reset();
  assert.match(planCardHTML(composePlan(mk(3), { nowMs: sat('10:05') })), /data-toggle="todo"[^>]*aria-expanded="true">to do · 3/);
  assert.match(planCardHTML(composePlan(mk(5), { nowMs: sat('10:05') })), /aria-expanded="false">to do · 5/);
  ui.open.set('todo', true);
  assert.match(planCardHTML(composePlan(mk(5), { nowMs: sat('10:05') })), /data-plan-check="t4"/);
  reset();
});

test('whole-trip sheet still shows every detail with no folds', () => {
  const html = planSheetHTML(mk(), {});
  assert.ok(html.includes('main gate') && html.includes('be early') && html.includes('Robin meets us'));
  assert.ok(!html.includes('data-toggle'));
});

const view = (over = {}) => ({
  target: '2026-12-15', calendarConnected: true, settings: { show: { inbox: true } }, ctx: { oura: null }, nowMs: Date.parse('2026-12-15T13:40:00Z'),
  chores: [{ key: 'bins:2026-12-16', label: 'trash', text: 'goes out tonight', done: false }],
  written: { package_notes: [], body_note: '' },
  bridge: { version: 3, inbox: { ok: true, waiting: [{ id: 'm', from: 'Little Shop', reason: 'asks you to confirm', subject: '<b>hi</b>', date: '2026-12-15T12:00:00Z', url: 'https://mail.example.com/m' }], packages: [] } },
  home: { dinner: { meals: { dinner: { name: 'Chicken Tacos' } }, eatBy: 'dinner club at 7, eat by 6:15' },
    rundown: { clock: '5:41am', forDate: '2026-12-15', stale: false, note: 'a quiet day.', money: { line: 'one bill', bills: [{ text: 'card · $12 · tue' }], budget: null, over: [], notable: [] }, fantasy: null, playlist: null } },
  ...over,
});

test('rundown rows: order, one mail links straight out, several fold open', () => {
  const rows = rundownRows(view());
  assert.deepEqual(rows.map((r) => r.key), ['bins:2026-12-16', 'waiting', 'dinner', 'money']);
  assert.deepEqual(rows[1], { key: 'waiting', label: 'waiting', text: 'little shop asks you to confirm', href: 'https://mail.example.com/m' });
  assert.equal(rows[2].text, 'chicken tacos · eat by 6:15');
  const two = view();
  two.bridge.inbox.waiting.push({ id: 'n', from: 'Bank', reason: 'wants a reply', subject: 's', date: '2026-12-15T11:00:00Z', url: '' });
  const w = rundownRows(two)[1];
  assert.equal(w.text, 'little shop asks you to confirm · 1 more');
  assert.equal(w.detail.length, 2);
});

test('rundown: tomorrow stops before sleep and money; the note only for its own day; mail is escaped', () => {
  reset();
  const ahead = view({ tomorrow: {}, target: '2026-12-16' });
  assert.ok(!rundownRows(ahead).some((r) => r.key === 'money'));
  assert.ok(!rundownHTML(ahead).includes('a quiet day.'));
  assert.ok(rundownHTML(view()).includes('a quiet day.'));
  ui.open.set('rd:waiting', true);
  const v = view();
  v.bridge.inbox.waiting[0].url = '';
  const html = rundownHTML(v);
  assert.ok(html.includes('&lt;b&gt;hi') && !html.includes('<b>hi'));
  assert.equal(rundownHTML(view({ chores: [], bridge: null, home: {} })), '', 'nothing to say: no card');
  reset();
});

test('hours: now and six two-hour steps, am or pm only where it changes', () => {
  const model = normalize(raw, {}, 'imperial');
  const now = model.hours[30].time; // 6am on the second day of the fixture
  const steps = hourSteps(model, now);
  assert.deepEqual(steps.map((s) => s.label), ['now', '8am', '10', 'noon', '2pm', '4', '6']);
  assert.deepEqual(hourSteps(model, now, now.slice(0, 10)).map((s) => s.label), ['6am', '8', '10', 'noon', '2pm', '4', '6']);
  assert.match(stripHTML({ ctx: { model, now } }), />now<\/span><span>[^<]*(am|pm)<\/span>/, 'the strip is labelled like the columns');
});

test('week: place separators where an away stretch starts and ends', () => {
  const travel = buildResult([{ id: 'p', city: 'Portland', region: '', lat: 45.5, lon: -122.7, departDate: '2026-12-18', returnDate: '2026-12-21', lodging: true }]);
  const dates = ['17', '18', '19', '20', '21', '22', '23'].map((d) => `2026-12-${d}`);
  assert.deepEqual(placeBreaks(travel, dates, 'Phoenix'), ['', '', 'in portland', '', '', 'back in phoenix', '']);
});

test('the next day with something on the clock', () => {
  const e = [{ allDay: false, date: '2026-12-18', ls: '2026-12-18T16:00', title: 'Museum visit' }];
  assert.equal(nextStart(e, '2026-12-15', '2026-12-15'), 'friday starts at 4pm with Museum visit');
  assert.equal(nextStart(e, '2026-12-18', '2026-12-18'), '');
});

test('money details: a small word per group, one line per item', () => {
  const row = (line) => rundownRows({ home: { rundown: { money: { line, bills: [{ text: 'city power · $88.20 · thursday' }, { text: 'water · $40 · friday' }], budget: { text: '$4,120 of $6,000', status: 'on pace' }, over: [], notable: [] } } }, settings: { show: {} } }).find((r) => r.key === 'money');
  const due = [{ head: 'due' }, { text: 'city power · $88.20 · thursday' }, { text: 'water · $40 · friday' }, { head: 'budget' }];
  assert.deepEqual(row('power bill thursday').detail, [...due, { text: '$4,120 of $6,000 · on pace' }]);
  // without a line of its own the row shows the budget, so the details don't say it again
  assert.equal(row('').text, '$4,120 of $6,000');
  assert.deepEqual(row('').detail, [...due, { text: 'on pace' }]);
});

test('alert text: hand-wrapped lines join; blank lines and "*" items stay', () => {
  assert.equal(unwrapAlert('* WHAT...Lows near 30 in the\r\ncolder valleys.\r\n\r\n* WHEN...Until\r\n9 AM.\nBring in pets\n* WHERE...Valleys.\n'),
    '* WHAT...Lows near 30 in the colder valleys.\n\n* WHEN...Until 9 AM. Bring in pets\n* WHERE...Valleys.');
  assert.equal(unwrapAlert(undefined), '');
});
