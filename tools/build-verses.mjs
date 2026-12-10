#!/usr/bin/env node
// Builds data/verses.json and js/verses.js from the Berean Standard Bible JSON (public domain) and tools/verse-list.mjs.
// Usage: node tools/build-verses.mjs /path/to/BSB.json
// Fails loudly (exit 1) on any missing book, chapter or verse. Output is deterministic.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DAYS, SPECIAL } from './verse-list.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = process.argv[2];
if (!src) { console.error('usage: node tools/build-verses.mjs /path/to/BSB.json'); process.exit(1); }

const fail = (msg) => { console.error(`build-verses: ${msg}`); process.exit(1); };

// Display book name -> name in the source JSON (everything else matches as is).
const SOURCE_NAME = { Psalm: 'Psalms', Revelation: 'Revelation of John' };
const ROMAN = { 1: 'I', 2: 'II', 3: 'III' };
const sourceBook = (display) => {
  if (SOURCE_NAME[display]) return SOURCE_NAME[display];
  const m = /^([123]) (.+)$/.exec(display);
  return m ? `${ROMAN[m[1]]} ${m[2]}` : display;
};

const bsb = JSON.parse(readFileSync(src, 'utf8'));
if (!bsb || !Array.isArray(bsb.books)) fail('source has no books array');
const books = new Map(bsb.books.map((b) => [b.name, b]));

/** Removes markup and footnote artifacts, collapses whitespace. */
const clean = (t) => String(t)
  .replace(/<[^>]*>/g, '')
  .replace(/\{[^}]*\}/g, '')
  .replace(/\[[^\]]*\]/g, '')
  .replace(/[¶†*]/g, '')
  .replace(/\s+/g, ' ')
  .trim();

/**
 * Drops a quotation mark that the verse opens or closes without its partner (the source closes quotes that began in an
 * earlier verse). Apostrophes inside words (don’t, God’s) are not quote marks.
 */
export function balanceQuotes(text) {
  let t = text.trim();
  const count = (re) => (t.match(re) || []).length;
  for (let guard = 0; guard < 6; guard++) {
    const dOpen = count(/“/g); const dClose = count(/”/g);
    const sOpen = count(/‘/g); const sClose = count(/(?<!\p{L})’|’(?!\p{L})/gu);
    if (dOpen === 0 && dClose > 0 && t.endsWith('”')) t = t.slice(0, -1).trim();
    else if (dClose === 0 && dOpen > 0 && t.startsWith('“')) t = t.slice(1).trim();
    else if (sOpen === 0 && sClose > 0 && t.endsWith('’')) t = t.slice(0, -1).trim();
    else if (sClose === 0 && sOpen > 0 && t.startsWith('‘')) t = t.slice(1).trim();
    else break;
  }
  return t;
}

function resolve(ref) {
  const m = /^(.+) (\d+):(\d+)(?:-(\d+))?$/.exec(ref);
  if (!m) fail(`bad reference "${ref}"`);
  const [, book, ch, v1s, v2s] = m;
  const chapter = +ch; const v1 = +v1s; const v2 = v2s ? +v2s : v1;
  if (v2 < v1) fail(`backwards range in "${ref}"`);
  if (v2 - v1 + 1 > 3) fail(`"${ref}" is longer than 3 verses`);
  const b = books.get(sourceBook(book));
  if (!b) fail(`book not found for "${ref}" (looked for "${sourceBook(book)}")`);
  const c = b.chapters.find((x) => +x.chapter === chapter);
  if (!c) fail(`chapter not found for "${ref}"`);
  const parts = [];
  for (let v = v1; v <= v2; v++) {
    const found = c.verses.find((x) => +x.verse === v);
    if (!found) fail(`verse not found for "${ref}" (verse ${v})`);
    const t = clean(found.text);
    if (!t) fail(`empty text for "${ref}" (verse ${v})`);
    parts.push(t);
  }
  const verses = v1 === v2 ? String(v1) : `${v1}-${v2}`;
  return { ref: `${book} ${chapter}:${v1 === v2 ? v1 : `${v1}–${v2}`}`, book, chapter, verses, text: balanceQuotes(parts.join(' ')) };
}

if (DAYS.length !== 366) fail(`expected 366 day references, got ${DAYS.length}`);
const seen = new Map();
const days = DAYS.map((r, i) => {
  const e = resolve(r);
  if (seen.has(e.ref)) fail(`duplicate reference ${e.ref} (slots ${seen.get(e.ref)} and ${i})`);
  seen.set(e.ref, i);
  return e;
});
const special = {};
for (const [k, r] of Object.entries(SPECIAL)) {
  const e = resolve(r);
  if (seen.has(e.ref)) fail(`special "${k}" repeats ${e.ref}`);
  seen.set(e.ref, k);
  special[k] = e;
}

// Review aids (not failures): overlapping ranges, and psalm titles that the source runs into verse 1.
const spans = days.concat(Object.values(special)).map((e) => { const [a, b = a] = e.verses.split('-').map(Number); return { e, a, b }; });
for (let i = 0; i < spans.length; i++) for (let j = i + 1; j < spans.length; j++) {
  const x = spans[i]; const y = spans[j];
  if (x.e.book === y.e.book && x.e.chapter === y.e.chapter && x.a <= y.b && y.a <= x.b) console.warn(`warning: overlap ${x.e.ref} / ${y.e.ref}`);
}
for (const e of days) if (e.book === 'Psalm' && /^1(-|$)/.test(e.verses) && e.chapter !== 1) console.warn(`warning: ${e.ref} starts at verse 1 (may include a psalm title)`);

const out = { v: 1, translation: 'BSB', translationName: 'Berean Standard Bible', days, special };
const json = JSON.stringify(out, null, 1) + '\n';
mkdirSync(join(root, 'data'), { recursive: true });
writeFileSync(join(root, 'data', 'verses.json'), json);
writeFileSync(join(root, 'js', 'verses.js'),
  `// Generated by tools/build-verses.mjs from the Berean Standard Bible (public domain). Do not edit by hand.\nexport default ${JSON.stringify(out, null, 1)};\n`);
console.log(`wrote ${days.length} days + ${Object.keys(special).length} specials`);
