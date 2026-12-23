#!/usr/bin/env node
// Builds data/airports.json from airport-codes.csv of datasets/airport-codes (data from OurAirports, public domain).
// Usage: node tools/build-airports.mjs /path/to/airport-codes.csv
// Keeps rows with an IATA code that are large airports anywhere or medium airports in the US. Output is deterministic.
// The web app and the Android widget both read the file, so its format must not change.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Airports whose municipality is not the city people say they are flying to.
const CITY = { DFW: 'Dallas', IAD: 'Washington', NRT: 'Tokyo' };

/** CSV text to rows of fields; quoted fields may hold commas, quotes ("") and newlines. */
export function parseCSV(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; } else if (c === '\n') { rows.push([...row, field]); row = []; field = ''; } else if (c !== '\r') field += c;
  }
  if (field || row.length) rows.push([...row, field]);
  return rows;
}

/** The city a traveller would name: the municipality without bracketed parts or anything after "/" or ",". */
export function cleanCity(code, municipality, name) {
  if (CITY[code]) return CITY[code];
  const city = String(municipality || '').replace(/\([^)]*\)?/g, '').split(/[/,]/)[0].replace(/\s+/g, ' ').trim();
  return city || String(name || '').replace(/\s*(International )?Airport\b.*$/i, '').trim();
}

/** CSV text to the compact rows: [code, city, US state, country, lat, lon, large], sorted by code. */
export function airportRows(text) {
  const [head, ...rows] = parseCSV(text);
  const col = Object.fromEntries(head.map((h, i) => [h, i]));
  const out = new Map();
  for (const r of rows) {
    const type = r[col.type];
    const code = r[col.iata_code];
    const country = r[col.iso_country];
    const large = type === 'large_airport';
    if (!/^[A-Z]{3}$/.test(code || '') || !(large || (type === 'medium_airport' && country === 'US'))) continue;
    const [lat, lon] = String(r[col.coordinates]).split(',').map((x) => Math.round(parseFloat(x) * 1000) / 1000);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || (out.has(code) && !large)) continue;
    const state = country === 'US' ? String(r[col.iso_region]).split('-')[1] || '' : '';
    out.set(code, [code, cleanCity(code, r[col.municipality], r[col.name]), state, country, lat, lon, large ? 1 : 0]);
  }
  return [...out.values()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const src = process.argv[2];
  if (!src) { console.error('usage: node tools/build-airports.mjs /path/to/airport-codes.csv'); process.exit(1); }
  const rows = airportRows(readFileSync(src, 'utf8'));
  if (rows.length < 500) { console.error(`build-airports: only ${rows.length} airports, is this the right file?`); process.exit(1); }
  const json = `{"v":1,"a":[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]}\n`;
  writeFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'airports.json'), json);
  console.log(`build-airports: ${rows.length} airports, ${(Buffer.byteLength(json) / 1024).toFixed(1)} KB`);
}
