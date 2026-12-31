// Multi-device setup helpers. Everything here is fictional.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  toBase64Url, fromBase64Url, extractKeyFromUrl, isValidKey, pickPortable, buildPayload, encodePayload, decodePayload,
  buildSetupLink, parseSetupHash, applySetup, summarizeSetup, sanitizePortable, MAX_ENCODED, parseKeyHash,
} from '../js/devicesetup.js';
import { DEFAULT_SETTINGS, normalizeSettings, settingsChange } from '../js/store.js';

const KEY = 'k3Y_abcdEFGH-1234567890xyz';
const URL_EXEC = 'https://script.google.com/macros/s/AKfycbFAKE_deployment_id/exec';
const device = () => normalizeSettings({
  home: { name: 'Zürich', region: 'Zürich', lat: 47.3769, lon: 8.5417, countryCode: 'CH', timezone: 'Europe/Zurich' },
  homeLabel: 'casa', units: 'metric', theme: 'dark',
  calendar: { url: URL_EXEC, secret: KEY },
  show: { inbox: false, oura: false },
  calendars: { 'Family': { label: 'fam', color: 'sage', show: true }, 'Spam': { show: false } },
  evening: { enabled: true, start: '19:30' },
  trip: { manual: { city: 'São Paulo', region: 'SP', countryCode: 'BR', lat: -23.55, lon: -46.63, departDate: '2026-12-01', returnDate: '2026-12-05' }, checklist: ['passport', 'chargers'] },
  phoenix: { power: { enabled: true, windows: [{ days: [1, 2], start: '15:00', end: '18:00' }], months: [6, 7], mode: 'hot', hotAt: 95 }, watering: { enabled: true, days: [2, 5] } },
  chores: [{ id: 'c1', name: 'trash', kind: 'bin', rule: { type: 'weekly', day: 3 }, holiday: true, last: null, start: '2026-11-01' }],
  workout: { workCalendars: ['Office'], window: 'morning' },
  ai: { enabled: true, key: 'sk-ant-FAKEFAKEFAKE', model: 'claude-haiku-5-5' },
});

test('base64url round trips non-ASCII text and is url safe', () => {
  for (const text of ['São Paulo · Zürich 東京 🌧', '', '???>>>~~~', 'a'.repeat(5000)]) {
    const enc = toBase64Url(text);
    assert.match(enc, /^[A-Za-z0-9_-]*$/);
    assert.equal(fromBase64Url(enc), text);
  }
  assert.throws(() => fromBase64Url('not base64!'));
  assert.throws(() => fromBase64Url('/w=='), 'standard base64 alphabet is rejected');
});

test('key format: 16+ of [A-Za-z0-9_-]', () => {
  assert.ok(isValidKey(KEY));
  assert.ok(isValidKey('a'.repeat(16)));
  for (const bad of ['', 'short', 'a'.repeat(15), 'has space in the key!!', 'ünïcode-key-1234567', null, undefined, 42]) assert.ok(!isValidKey(bad), String(bad));
});

test('extractKeyFromUrl: key only, key with other params, no key, malformed', () => {
  assert.deepEqual(extractKeyFromUrl(`${URL_EXEC}?key=${KEY}`), { url: URL_EXEC, key: KEY, found: true });
  assert.deepEqual(extractKeyFromUrl(`  ${URL_EXEC}?days=14&key=${KEY}&from=1,2#frag `), { url: URL_EXEC, key: KEY, found: true });
  assert.deepEqual(extractKeyFromUrl(`${URL_EXEC}?key=${encodeURIComponent('a b')}`), { url: URL_EXEC, key: 'a b', found: true }, 'invalid keys are returned for the caller to reject');
  assert.deepEqual(extractKeyFromUrl(`${URL_EXEC}?key=`), { url: URL_EXEC, key: '', found: true });
  assert.deepEqual(extractKeyFromUrl(URL_EXEC), { url: URL_EXEC, key: null, found: false });
  assert.deepEqual(extractKeyFromUrl(`${URL_EXEC}?days=14`), { url: `${URL_EXEC}?days=14`, key: null, found: false }, 'no key: left as typed');
  for (const bad of ['', 'not a url', 'script.google.com/macros/s/x/exec?key=abc', 'javascript:alert(1)?key=abcdefabcdefabcdef', 'https://', null, undefined]) {
    const r = extractKeyFromUrl(bad);
    assert.equal(r.found, false, String(bad));
    assert.equal(r.key, null);
  }
});

test('pickPortable keeps portable settings and never the Claude key by default', () => {
  const p = pickPortable(device());
  assert.equal(p.home.name, 'Zürich');
  assert.equal(p.homeLabel, 'casa');
  assert.equal(p.units, 'metric');
  assert.equal(p.theme, 'dark');
  assert.deepEqual(p.calendar, { url: URL_EXEC, secret: KEY });
  assert.equal(p.show.inbox, false);
  assert.equal(p.calendars.Family.label, 'fam');
  assert.equal(p.evening.start, '19:30');
  assert.equal(p.trip.manual.city, 'São Paulo');
  assert.deepEqual(p.trip.checklist, ['passport', 'chargers']);
  assert.equal(p.phoenix.power.hotAt, 95);
  assert.deepEqual(p.phoenix.watering.days, [2, 5]);
  assert.equal(p.chores[0].name, 'trash');
  assert.deepEqual(p.workout, { workCalendars: ['Office'], window: 'morning' });
  assert.equal('ai' in p, false);
  assert.ok(!JSON.stringify(p).includes('sk-ant'));
});

test('pickPortable includes the Claude key only when asked, and drops unknown or cache-like fields', () => {
  const s = { ...device(), fbAuth: { token: 'x' }, aiCache: { result: 1 }, wx: { big: true } };
  const p = pickPortable(s, { includeClaudeKey: true });
  assert.deepEqual(p.ai, { enabled: true, key: 'sk-ant-FAKEFAKEFAKE', model: 'claude-haiku-5-5' });
  assert.deepEqual(Object.keys(p).filter((k) => !(k in DEFAULT_SETTINGS)), []);
  assert.ok(!JSON.stringify(p).includes('fbAuth'));
  // ticked, but no key typed: nothing to carry
  assert.equal('ai' in pickPortable({ ...device(), ai: { enabled: false, key: '', model: 'm' } }, { includeClaudeKey: true }), false);
});

test('defaults are left out so links stay short', () => {
  const p = pickPortable(normalizeSettings({ home: device().home }));
  assert.deepEqual(Object.keys(p), ['home']);
});

test('payload shape and round trip', () => {
  const now = Date.UTC(2026, 10, 22, 12, 0, 0);
  const pl = buildPayload(device(), { now });
  assert.equal(pl.v, 1); assert.equal(pl.app, 'home-life'); assert.equal(pl.exportedAt, '2026-11-22T12:00:00.000Z');
  const enc = encodePayload(device(), { now });
  const dec = decodePayload(enc);
  assert.equal(dec.ok, true);
  assert.deepEqual(dec.payload, pl);
  assert.deepEqual(dec.settings, pl.settings);
  // apply on a fresh device gives back the portable settings, with the other device's own Claude key untouched
  const fresh = normalizeSettings({ ai: { enabled: false, key: 'sk-ant-OTHER', model: 'x' }, calendar: { url: '', secret: 'ownkey_ownkey_ownkey' } });
  const merged = applySetup(fresh, dec.settings);
  assert.deepEqual(pickPortable(merged), pickPortable(device()));
  assert.equal(merged.calendar.secret, KEY);
  assert.equal(merged.ai.key, 'sk-ant-OTHER');
});

test('Claude key travels only when included, and applies', () => {
  const off = decodePayload(encodePayload(device()));
  assert.equal(off.settings.ai, undefined);
  const on = decodePayload(encodePayload(device(), { includeClaudeKey: true }));
  const merged = applySetup(normalizeSettings({}), on.settings);
  assert.equal(merged.ai.key, 'sk-ant-FAKEFAKEFAKE');
  assert.equal(merged.ai.enabled, true);
});

test('applying replaces portable settings with defaults for anything left out', () => {
  const cur = device();
  const merged = applySetup(cur, { home: null, units: 'imperial' });
  assert.equal(merged.home, null);
  assert.equal(merged.homeLabel, 'home');
  assert.deepEqual(merged.chores, []);
  assert.equal(merged.trip.manual, null);
  assert.deepEqual(merged.calendar, cur.calendar, 'no google url in the link: this device keeps its connection');
  assert.deepEqual(merged.show, DEFAULT_SETTINGS.show);
});

test('non-ASCII city survives the whole link', () => {
  const link = buildSetupLink('http://localhost:8000/', device());
  assert.ok(link.startsWith('http://localhost:8000/#setup='));
  assert.match(link.slice(link.indexOf('#setup=') + 7), /^[A-Za-z0-9_-]+$/);
  const r = parseSetupHash(link.slice(link.indexOf('#')));
  assert.equal(r.ok, true);
  assert.equal(r.settings.home.name, 'Zürich');
  assert.equal(r.settings.trip.manual.city, 'São Paulo');
});

test('parseSetupHash ignores other hashes', () => {
  for (const h of ['', '#', '#settings', '#setup', '#Setup=abc', null, undefined]) assert.equal(parseSetupHash(h), null, String(h));
});

const enc = (obj) => toBase64Url(JSON.stringify(obj));
test('bad, foreign and oversized payloads are rejected with a one-line error', () => {
  const good = { v: 1, app: 'home-life', settings: { units: 'metric' } };
  assert.equal(decodePayload(enc(good)).ok, true);
  const cases = [
    '', 'not*base64', enc(good).slice(0, 10), toBase64Url('not json'),
    enc([]), enc('str'), enc(null),
    enc({ ...good, v: 2 }), enc({ ...good, v: '1' }), enc({ v: 1, settings: {} }),
    enc({ ...good, app: 'other-app' }),
    enc({ v: 1, app: 'home-life' }), enc({ ...good, settings: 'x' }), enc({ ...good, settings: [] }), enc({ ...good, settings: null }),
    'A'.repeat(MAX_ENCODED + 1),
  ];
  for (const c of cases) {
    const r = decodePayload(c);
    assert.equal(r.ok, false, c.slice(0, 30));
    assert.equal(typeof r.error, 'string');
    assert.ok(r.error.length > 0 && !r.error.includes('\n'));
  }
  assert.equal(decodePayload(undefined).ok, false);
  assert.equal(parseSetupHash('#setup=' + enc({ ...good, app: 'x' })).ok, false);
});

test('hostile settings are sanitized: bad types dropped, keys validated, script and html not carried', () => {
  const evil = {
    v: 1, app: 'home-life',
    settings: {
      home: { name: '<img src=x onerror=1>', lat: 'NaN', lon: 5 }, units: 'kelvin', theme: 'neon',
      calendar: { url: 'javascript:alert(1)', secret: 'short' },
      show: { inbox: 'yes', oura: false, bogus: true }, chores: [{ id: 'x' }, 5, null],
      trip: { manual: { city: 'X', lat: 1, lon: 2, departDate: 'soon', returnDate: 'later' }, checklist: [1, 2] },
      __proto__x: 1, constructor: { a: 1 }, ai: { key: '' },
    },
  };
  const r = decodePayload(enc(evil));
  assert.equal(r.ok, true);
  const s = r.settings;
  assert.equal(s.home, null);
  assert.equal(s.units, undefined); assert.equal(s.theme, undefined);
  assert.deepEqual(s.calendar, { url: '', secret: '' });
  assert.deepEqual(s.show, { oura: false });
  assert.deepEqual(s.chores, []);
  assert.deepEqual(s.trip, { manual: null, checklist: null, ignore: [] });
  assert.equal(s.ai, undefined);
  assert.equal(applySetup(normalizeSettings({}), s).units, 'imperial');
});

test('a link whose url carries ?key= is stored as the bare url', () => {
  const r = decodePayload(enc({ v: 1, app: 'home-life', settings: { calendar: { url: `${URL_EXEC}?key=${KEY}&x=1`, secret: KEY } } }));
  assert.equal(r.settings.calendar.url, URL_EXEC);
});

test('summarizeSetup says what will be applied', () => {
  const m = applySetup(normalizeSettings({}), decodePayload(encodePayload(device())).settings);
  const lines = summarizeSetup(m).join('\n');
  assert.match(lines, /home: zürich, zürich \(called "casa"\)/);
  assert.match(lines, /google: connected/);
  assert.match(lines, /trip: são paulo, 2026-12-01 to 2026-12-05/);
  assert.match(lines, /chores: 1/);
  assert.match(lines, /claude api key: not included/);
  assert.ok(!lines.includes(KEY), 'the key is never shown');
  const empty = summarizeSetup(normalizeSettings({})).join('\n');
  assert.match(empty, /home: not set/); assert.match(empty, /google: not connected/); assert.match(empty, /trip: none/); assert.match(empty, /chores: 0/);
});

test('hidden trips travel with the link: valid, current ones only, at most 20', () => {
  const now = Date.UTC(2026, 11, 10, 18);
  const keep = { id: 'portland|2026-12-12', city: 'Portland', until: '2026-12-15' };
  const s = sanitizePortable({ trip: { ignore: [
    keep, { ...keep, until: '2026-12-09' }, { ...keep, until: 'soon' }, { id: '', city: '', until: '2026-12-20' }, 'x', null,
    { id: 'i'.repeat(200), city: 'c'.repeat(200), until: '2026-12-10', extra: 1 },
  ] } }, { now });
  assert.deepEqual(s.trip.ignore, [keep, { id: 'i'.repeat(80), city: 'c'.repeat(80), until: '2026-12-10' }]);
  const many = Array.from({ length: 30 }, (_, i) => ({ id: `t${i}`, city: 'x', until: '2099-01-01' }));
  assert.equal(sanitizePortable({ trip: { ignore: many } }).trip.ignore.length, 20);
});

test('hidden trips round trip through settings and a setup link; old links have none', () => {
  const ignore = [{ id: 'portland|2099-01-02', city: 'Portland', until: '2099-01-05' }];
  const s = normalizeSettings({ trip: { ignore } });
  assert.deepEqual(pickPortable(s).trip.ignore, ignore);
  assert.deepEqual(applySetup(normalizeSettings({}), decodePayload(encodePayload(s)).settings).trip.ignore, ignore);
  const old = decodePayload(toBase64Url(JSON.stringify({ v: 1, app: 'home-life', settings: { trip: { manual: null, checklist: ['x'] } } })));
  assert.deepEqual(applySetup(s, old.settings).trip, { manual: null, checklist: ['x'], ignore: [] });
  assert.deepEqual(normalizeSettings({ trip: { ignore: 'x' } }).trip.ignore, []);
});

test('parseKeyHash: a key link, a damaged one, and other addresses', () => {
  assert.deepEqual(parseKeyHash(`#key=${KEY}`), { key: KEY });
  assert.deepEqual(parseKeyHash(`#key= ${KEY}\nsent from my phone`), { key: KEY });
  assert.deepEqual(parseKeyHash('#key=cut'), { key: '' });
  assert.deepEqual(parseKeyHash('#key='), { key: '' });
  for (const h of ['', '#week', '#setup=abc', undefined]) assert.equal(parseKeyHash(h), null, String(h));
});

test('summarizeSetup: a link without a key says this device keeps its own', () => {
  const line = (o) => summarizeSetup(device(), o).find((l) => l.startsWith('google:'));
  assert.equal(line(), 'google: connected (your script link and key)');
  assert.equal(line({ keepsKey: true }), 'google: your script link (this device keeps its own key)');
});

test('settingsChange: nothing, a repaint, or a reload', () => {
  const was = device();
  assert.equal(settingsChange(was, device()), '');
  const reordered = Object.fromEntries(Object.entries(was).reverse());
  reordered.calendar = { secret: was.calendar.secret, url: was.calendar.url };
  assert.equal(settingsChange(was, reordered), '');
  assert.equal(settingsChange({ calendar: { url: URL_EXEC, secret: KEY } }, normalizeSettings({ calendar: { url: URL_EXEC, secret: KEY } })), '');
  assert.equal(settingsChange(was, { ...was, chores: [] }), 'repaint');
  assert.equal(settingsChange(was, { ...was, calendar: { ...was.calendar, secret: 'another-key-0123456789' } }), 'reload');
  assert.equal(settingsChange(was, { ...was, home: { ...was.home, lat: 1 } }), 'reload');
});

test('applySetup keeps the google connection unless the link brings a url', () => {
  const cur = device();
  const other = 'another-key-0123456789';
  assert.deepEqual(applySetup(cur, { calendar: { url: '', secret: other } }).calendar, cur.calendar);
  assert.deepEqual(applySetup(cur, { calendar: { url: `${URL_EXEC}2`, secret: other } }).calendar, { url: `${URL_EXEC}2`, secret: other });
  assert.deepEqual(applySetup(cur, { calendar: { url: `${URL_EXEC}2` } }).calendar, { url: `${URL_EXEC}2`, secret: KEY });
});
