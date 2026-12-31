// Settings: the menu as data, what a pasted key means, the widget link and the trip and chore lines. All fictional.
import test from 'node:test';
import assert from 'node:assert/strict';
import { menuGroups, sectionId, clockWords } from '../js/settings.js';
import { readKeyInput, keyFailure, googleState, BLANK_KEY } from '../js/settings-google.js';
import { widgetIntent, shareable } from '../js/setupui.js';
import { separateBrowser } from '../js/settings-base.js';
import { tripLine, tripRows, choreLine } from '../js/settings2.js';
import { ouraLine } from '../js/settings-connections.js';
import { decodePayload, encodePayload, buildSetupLink, parseSetupHash, applySetup } from '../js/devicesetup.js';
import { normalizeSettings } from '../js/store.js';

const KEY = 'fictional-key-0123456789';
const URL_EXEC = 'https://script.google.com/macros/s/FAKE/exec';
const base = (over = {}) => normalizeSettings({ home: { name: 'Springfield', region: 'IL', lat: 39.8, lon: -89.6 }, ...over });
const values = (s, st) => Object.fromEntries(menuGroups(s, st).flatMap((g) => g.items.map((i) => [i.id, i.value])));

test('menu: groups and labels in order', () => {
  const g = menuGroups(base());
  assert.deepEqual(g.map((x) => x.title), ['you', 'connections', 'your stuff', 'devices']);
  assert.deepEqual(g.flatMap((x) => x.items.map((i) => i.label)), ['home', 'look', 'daily verse', 'evening', 'google', 'meal plan', 'rack timer', 'oura', 'claude writing',
    'calendars', 'chores', 'trips', 'trip plan', 'home extras', 'other devices', 'android widget', 'install']);
});

test('menu: values on a fresh device', () => {
  assert.deepEqual(values(base()), {
    home: 'springfield', look: 'auto · °F', verse: 'on · niv', evening: 'from 6pm', google: 'not connected', meals: 'not connected', rack: 'not connected', oura: 'not connected', claude: 'off',
    calendars: 'none yet', chores: 'none', trips: 'none', plan: 'none', extras: 'off', devices: 'link or qr code', widget: 'set it up', install: 'add it',
  });
});

test('menu: google says what is wrong, and only that is marked', () => {
  const s = base({ calendar: { url: URL_EXEC, secret: KEY } });
  const row = (id) => menuGroups(s, { issues: id ? [{ id }] : [] })[1].items[0];
  assert.deepEqual([row().value, row().bad], ['connected', false]);
  assert.deepEqual([row('cal-key').value, row('cal-key').bad], ["key doesn't match", true]);
  assert.equal(row('cal-link').value, 'not working');
  assert.equal(row('cal-slow').value, 'not answering');
  assert.equal(row('cal-update').value, 'out of date');
  assert.equal(googleState(base()), 'none');
});

test('menu: values from the status', () => {
  const chores = [{ name: 'trash' }, { name: 'recycling' }];
  const s = base({ units: 'metric', theme: 'dark', chores, ai: { enabled: true, key: 'sk-fake' }, phoenix: { watering: { enabled: true, days: [] } } });
  const v = values(s, {
    today: '2026-12-15', installed: true, meals: { connected: true }, rack: { updatedAt: '7am' }, oura: { data: { ok: true } },
    calendars: [{ show: true }, { show: false }, { show: true }], plan: { title: 'Lake Weekend' },
    trips: [{ id: 'p', city: 'Portland', departDate: '2026-12-18', returnDate: '2026-12-21' }],
  });
  assert.deepEqual([v.look, v.meals, v.rack, v.oura, v.claude, v.calendars, v.chores, v.trips, v.plan, v.extras, v.install],
    ['dark · °C', 'connected', 'on this device', 'connected', 'on', '2 shown', 'trash, recycling', 'portland', 'lake weekend', 'on', 'on this phone']);
  assert.equal(values(base({ chores: [{ name: 'a' }, { name: 'b' }, { name: 'c' }] })).chores, '3 chores');
});

test('old section ids still land', () => {
  assert.equal(sectionId('calendar'), 'google');
  assert.equal(sectionId('trip'), 'trips');
  assert.equal(sectionId('constructor'), '');
  assert.equal(clockWords('12:00'), 'noon');
  assert.equal(clockWords('00:00'), 'midnight');
  assert.equal(clockWords('18:30'), '6:30pm');
});

test('readKeyInput: the key however it was copied', () => {
  const key = { type: 'key', key: KEY };
  assert.deepEqual(readKeyInput(`  ${KEY}\n`), key);
  assert.deepEqual(readKeyInput(`'${KEY}'`), key);
  assert.deepEqual(readKeyInput(`const SECRET = '${KEY}';`), key);
  assert.deepEqual(readKeyInput(`const SECRET = ’${KEY}’;`), key);
  assert.deepEqual(readKeyInput(`/**\n * The SECRET below is a private key.\n */\nconst SECRET = "${KEY}";\nfunction doGet(e) { if (e.key !== SECRET) {} }`), key);
  assert.deepEqual(readKeyInput(`${URL_EXEC}?key=${KEY}&days=14`), { type: 'key', key: KEY, url: URL_EXEC });
});

test('readKeyInput: setup links, the blank copy, and nonsense', () => {
  const link = buildSetupLink('https://example.com/app/', base({ calendar: { url: URL_EXEC, secret: KEY } }));
  const r = readKeyInput(link);
  assert.equal(r.type, 'setup');
  assert.ok(link.endsWith(r.hash));
  assert.equal(readKeyInput(BLANK_KEY).type, 'blank');
  assert.equal(readKeyInput(`const SECRET = '${BLANK_KEY}';`).type, 'blank');
  assert.equal(readKeyInput('').type, 'empty');
  assert.equal(readKeyInput('too short').type, 'bad');
  assert.equal(readKeyInput(`${URL_EXEC}?key=nope`).type, 'bad');
});

test('a failed key test says nothing changed', () => {
  assert.equal(keyFailure({ kind: 'unauthorized' }), "that key doesn't match either. nothing changed.");
  assert.equal(keyFailure({ kind: 'network' }), "couldn't reach google, so nothing changed. try again in a minute.");
  assert.equal(keyFailure({ kind: 'timeout' }), keyFailure({ kind: 'network' }));
  assert.match(keyFailure({ kind: 'http', status: 404 }), /404.*nothing changed\.$/);
});

test('readKeyInput: a key link', () => {
  assert.deepEqual(readKeyInput(`here you go: https://example.com/app/#key=${KEY} thanks`), { type: 'link', hash: `#key=${KEY}` });
});

test('google is never "connected" after a failure with nothing to show', () => {
  const s = base({ calendar: { url: URL_EXEC, secret: KEY } });
  assert.equal(googleState(s, { issues: [], calendar: { error: 'no', fetchedAt: null } }), 'slow');
  assert.equal(googleState(s, { issues: [], calendar: { error: 'no', fetchedAt: 1 } }), 'ok');
  assert.equal(googleState(s, { issues: [{ id: 'cal-script' }] }), 'script');
  assert.equal(menuGroups(s, { issues: [{ id: 'cal-script' }] })[1].items[0].value, 'not working');
});

test('a dead link leaves the whole google connection out of the setup link', () => {
  const dead = base({ calendar: { url: URL_EXEC, secret: KEY } });
  const sent = parseSetupHash(buildSetupLink('', shareable(dead, [{ id: 'cal-link' }]))).settings;
  assert.equal(sent.calendar, undefined);
  const theirs = { url: 'https://script.google.com/macros/s/OTHER/exec', secret: 'receiver-key-9876543210' };
  assert.deepEqual(applySetup(base({ calendar: theirs }), sent).calendar, theirs);
});

test('a key known to be wrong is left out of the setup link, and the receiver keeps its own', () => {
  const wrong = base({ calendar: { url: URL_EXEC, secret: KEY } });
  const link = buildSetupLink('', shareable(wrong, [{ id: 'cal-key' }]));
  const sent = parseSetupHash(link).settings;
  assert.deepEqual(sent.calendar, { url: URL_EXEC, secret: '' });
  const theirs = 'receiver-key-9876543210';
  assert.equal(applySetup(base({ calendar: { url: '', secret: theirs } }), sent).calendar.secret, theirs);
  assert.equal(shareable(wrong, [{ id: 'cal-slow' }]), wrong);
  assert.equal(wrong.calendar.secret, KEY);
});

test('separateBrowser: a phone tab the installed app does not see', () => {
  const android = (end) => `Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) ${end}`;
  const chrome = android('Chrome/131.0 Mobile Safari/537.36');
  const samsung = android('SamsungBrowser/27.0 Chrome/125.0 Mobile Safari/537.36');
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
  const desktop = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0';
  assert.equal(separateBrowser(chrome, false), false);
  assert.equal(separateBrowser(samsung, false), true);
  assert.equal(separateBrowser(android('Chrome/131.0 Mobile Safari/537.36 EdgA/131.0'), false), true);
  assert.equal(separateBrowser(iphone, false), true);
  assert.equal(separateBrowser(iphone, true), false);
  assert.equal(separateBrowser(samsung, true), false);
  assert.equal(separateBrowser(desktop, false), false);
});

test('widget link: exact text, never the claude key, nothing in the fallback', () => {
  const s = base({ calendar: { url: URL_EXEC, secret: KEY }, ai: { enabled: true, key: 'sk-ant-fictional' } });
  const now = Date.now;
  Date.now = () => Date.parse('2026-12-15T13:00:00Z');
  try {
    const apk = 'https://example.com/app/android/';
    const tail = `#Intent;scheme=homelife;package=io.github.rmcodesstuff.homelife.widget;S.browser_fallback_url=https%3A%2F%2Fexample.com%2Fapp%2Fandroid%2F;end`;
    const link = widgetIntent(s, { apk });
    assert.equal(link, `intent://setup?d=${encodePayload(s)}${tail}`);
    assert.equal(widgetIntent(s, { apk, plan: 'z.abc+/=' }), `intent://setup?d=${encodePayload(s)}&p=z.abc%2B%2F%3D${tail}`);
    const sent = decodePayload(encodePayload(s));
    assert.equal(sent.settings.calendar.secret, KEY);
    assert.equal(sent.settings.ai, undefined);
  } finally { Date.now = now; }
});

test('trip lines', () => {
  const t = { city: 'Portland', departDate: '2026-12-08', returnDate: '2026-12-14' };
  assert.equal(tripLine(t), 'portland · dec 8 to 14');
  assert.equal(tripLine({ ...t, returnDate: '2027-01-02' }), 'portland · dec 8 to jan 2');
  assert.equal(tripLine({ ...t, returnDate: '2026-12-08' }), 'portland · dec 8');
  assert.equal(tripLine({ ...t, open: true }), 'portland · home date unknown');
  assert.equal(tripLine({ ...t, departKnown: false }), 'portland · until dec 14');
});

test('trips: hidden ones are listed apart until they have passed', () => {
  const trips = [{ id: 'a', city: 'Portland', departDate: '2026-12-18', returnDate: '2026-12-21' }, { id: 'b', city: 'Salem', departDate: '2026-12-01', returnDate: '2026-12-03' }];
  const s = base({ trip: { ignore: [{ id: 'a', city: 'Portland', until: '2026-12-21' }, { id: 'old', city: 'Bend', until: '2026-11-01' }] } });
  const r = tripRows(s, { today: '2026-12-15', trips });
  assert.deepEqual(r.shown, []);
  assert.deepEqual(r.hidden.map((x) => x.id), ['a']);
  assert.deepEqual(tripRows(base(), { today: '2026-12-15', trips }).shown.map((x) => x.id), ['a']);
  assert.deepEqual(tripRows(base(), {}).shown, []);
});

test('chore lines and the oura line', () => {
  assert.equal(choreLine({ name: 'trash', rule: { type: 'weekly', day: 4 } }), 'trash · thursdays');
  assert.equal(choreLine({ name: 'recycling', rule: { type: 'weeks', n: 2 } }), 'recycling · every 2 weeks');
  assert.equal(choreLine({ name: 'ac filter', rule: { type: 'days', n: 30 } }), 'ac filter · every 30 days');
  assert.equal(ouraLine('', null), 'connect google first. oura comes through your google script.');
  assert.equal(ouraLine(URL_EXEC, { version: 3, data: { ok: false, error: 'not_connected' } }), 'not connected');
  assert.equal(ouraLine(URL_EXEC, { version: 3, data: { ok: true, day: '2026-12-15', readiness: { score: 81.4 } } }, '2026-12-15'), 'connected · readiness 81 today');
});
