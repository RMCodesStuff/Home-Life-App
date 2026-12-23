// The airport list, its lookups and the tool that builds it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseAirports, loadAirports, airportByCode, airportByCity, cityKey } from '../js/airports.js';
import { airportRows, cleanCity, parseCSV } from '../tools/build-airports.mjs';

const raw = readFileSync(new URL('../data/airports.json', import.meta.url), 'utf8');
const json = JSON.parse(raw);
const list = parseAirports(json);
const code = (a) => a && a.code;

test('the built file is compact, sorted, one row per line', () => {
  assert.equal(json.v, 1);
  assert.ok(Buffer.byteLength(raw) < 120 * 1024, 'under 120 KB');
  assert.equal(raw.trim().split('\n').length, json.a.length + 2);
  const codes = json.a.map((r) => r[0]);
  assert.deepEqual(codes, [...new Set(codes)].sort());
  assert.ok(json.a.every((r) => r.length === 7 && r[1] && (r[3] === 'US' || r[2] === '')));
});

test('city names are the ones people say', () => {
  const want = {
    PHX: 'Phoenix', PDX: 'Portland', SEA: 'Seattle', DFW: 'Dallas', JFK: 'New York', LGA: 'New York', EWR: 'Newark', IAD: 'Washington',
    DCA: 'Washington', SNA: 'Santa Ana', MCO: 'Orlando', ORD: 'Chicago', MDW: 'Chicago', LHR: 'London', CDG: 'Paris', NRT: 'Tokyo', HND: 'Tokyo',
  };
  for (const [c, city] of Object.entries(want)) assert.equal(airportByCode(list, c).city, city, c);
  assert.deepEqual(airportByCode(list, 'PDX'), { code: 'PDX', city: 'Portland', state: 'OR', country: 'US', lat: 45.589, lon: -122.598, large: true });
  assert.equal(airportByCode(list, 'ZZZ'), null);
  assert.equal(airportByCode(list, ''), null);
});

test('city lookup: accents, punctuation, leading words and ranking', () => {
  assert.equal(cityKey('St. Louis'), cityKey('saint louis'));
  assert.equal(cityKey('SAN JOSÉ'), 'san jose');
  assert.equal(code(airportByCity(list, 'San Jose', { country: 'US' })), 'SJC');
  assert.equal(code(airportByCity(list, 'San Jose', { country: 'CR' })), 'SJO');
  assert.equal(airportByCity(list, 'Portland', { country: 'US', prefer: ['PHX', 'PWM'] }).code, 'PWM');
  assert.equal(airportByCity(list, 'Washington DC', { country: 'US' }).city, 'Washington');
  assert.equal(airportByCity(list, 'Dallas Fort Worth', { country: 'US' }).city, 'Dallas');
  assert.equal(airportByCity(list, 'Portl', { country: 'US' }), null, 'whole words only');
  assert.equal(airportByCity(list, '', { country: 'US' }), null);
  assert.equal(airportByCity([], 'Portland'), null);
  const fake = [['AAA', 'Fern', '', 'US', 0, 0, 0], ['BBB', 'Fern', '', 'CA', 0, 0, 1], ['CCC', 'Fern', '', 'US', 0, 0, 1]];
  const f = parseAirports({ a: fake });
  assert.equal(airportByCity(f, 'fern', { country: 'US' }).code, 'CCC');
  assert.equal(airportByCity(f.slice(0, 2), 'fern', { country: 'US' }).code, 'BBB', 'large anywhere beats medium here');
});

test('loadAirports: [] when it fails (and tries again), then kept in memory', async () => {
  const real = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = async () => { calls += 1; throw new Error('offline'); };
    assert.deepEqual(await loadAirports(), []);
    globalThis.fetch = async () => { calls += 1; return { ok: false }; };
    assert.deepEqual(await loadAirports(), []);
    globalThis.fetch = async (url) => { calls += 1; assert.equal(url, './data/airports.json'); return { ok: true, json: async () => json }; };
    assert.equal((await loadAirports()).length, list.length);
    await loadAirports();
    assert.equal(calls, 3);
  } finally { globalThis.fetch = real; }
});

test('the build tool filters rows and cleans city text', () => {
  const csv = [
    'ident,type,name,iso_country,iso_region,municipality,iata_code,coordinates',
    'A,large_airport,Alpha International Airport,FR,FR-X,"Alpha (Old Town, ""north"")",AAA,"1.23456, -2.5"',
    'B,medium_airport,Beta Airport,US,US-OR,Beta / Gamma,BBB,"3, 4"',
    'C,medium_airport,Elsewhere,FR,FR-X,Delta,CCC,"3, 4"',
    'D,closed,Gone,US,US-OR,Gone,DDD,"3, 4"',
    'E,large_airport,Echo International Airport,US,US-WA,,EEE,"5, 6"',
  ].join('\n');
  assert.deepEqual(airportRows(csv), [['AAA', 'Alpha', '', 'FR', 1.235, -2.5, 1], ['BBB', 'Beta', 'OR', 'US', 3, 4, 0], ['EEE', 'Echo', 'WA', 'US', 5, 6, 1]]);
  assert.equal(cleanCity('ZZZ', 'Cincinnati / Covington', 'x'), 'Cincinnati');
  assert.deepEqual(parseCSV('a,"b,c"\r\n'), [['a', 'b,c']]);
});
