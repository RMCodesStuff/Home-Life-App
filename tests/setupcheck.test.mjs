// What counts as broken or still to do on this device. All fictional.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setupIssues } from '../js/setupcheck.js';
import { normalizeSettings } from '../js/store.js';

// ---------- setup issues ----------
const healthy = () => ({
  hasCalendarUrl: true, calError: null, calFails: 0, hasCalendarData: true, today: '2026-12-21', show: normalizeSettings({}).show,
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
  assert.deepEqual(i.button, { label: 'connect', section: 'google' });
});
test('setup: a wrong key is broken and leads to the fix in google', () => {
  const [i] = setupIssues({ ...healthy(), calError: { kind: 'unauthorized' }, phone: true });
  assert.equal(i.id, 'cal-key');
  assert.equal(i.level, 'broken');
  assert.equal(i.text, "your calendar isn't showing on this phone. its key doesn't match your google script.");
  assert.deepEqual(i.button, { label: 'fix it', section: 'google' });
  assert.match(setupIssues({ ...healthy(), calError: { kind: 'unauthorized' }, phone: false })[0].text, /on this computer/);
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
  assert.equal(setupIssues(o)[0].button.section, 'google');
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
  assert.match(i.text, /ask claude to run the home life morning rundown/);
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
test('setup: only calendar trouble and an old script are broken, the rest is to do', () => {
  const nc = { connected: false, kind: 'not-connected' };
  const level = (o) => setupIssues(o).map((i) => `${i.id}:${i.level}`);
  assert.deepEqual(level({ ...healthy(), calError: { kind: 'http', status: 500 } }), ['cal-link:broken']);
  assert.deepEqual(level({ ...healthy(), mealStatus: nc, rackStatus: nc, hasRackData: false }), ['meals:todo', 'workout:todo']);
  assert.deepEqual(level({}), ['cal-none:todo']);
  const o = healthy(); o.bridge = { ...o.bridge, version: 2 };
  assert.deepEqual(level(o), ['cal-update:broken']);
});

test('a dead link, a crashed script and a silent google are told apart', () => {
  for (const kind of ['address', 'page', 'http', 'bad-json']) assert.deepEqual(ids({ ...healthy(), calError: { kind }, calFails: 1 }), ['cal-link'], kind);
  const [s] = setupIssues({ ...healthy(), calError: { kind: 'script' }, calFails: 1, phone: true });
  assert.deepEqual([s.id, s.level, s.text], ['cal-script', 'broken', "your calendar isn't showing on this phone. your google script ran into an error."]);
  const once = { ...healthy(), calError: { kind: 'network' }, calFails: 1, phone: true };
  assert.deepEqual(ids({ ...once, hasCalendarData: true }), []);
  assert.equal(setupIssues({ ...once, hasCalendarData: false })[0].text, "your calendar isn't showing on this phone. google isn't answering.");
});
