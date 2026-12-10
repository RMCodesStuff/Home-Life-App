import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import verses from '../js/verses.js';
import { DAYS, SPECIAL } from '../tools/verse-list.mjs';
import {
  slotOf, easterSunday, thanksgiving, specialKeyFor, verseFor, bibleAppUrl, gatewayUrl, readLink, bookCode,
  shareText, spokenVerse, normalizeVerseSettings, cleanTranslation, TRANSLATIONS,
} from '../js/verse.js';
import { verseCardHTML, installCardWanted, dismissedRecently, INSTALL_DISMISS_MS } from '../js/versecard.js';
import { normalizeSettings, DEFAULT_SETTINGS } from '../js/store.js';
import { sanitizePortable, pickPortable, applySetup } from '../js/devicesetup.js';
import { sectionSummaries, SECTION_ORDER } from '../js/settings.js';

const REF_RE = /^(?:[123] )?[A-Z][A-Za-z]+(?: of [A-Z][a-z]+)? \d{1,3}:\d{1,3}(?:–\d{1,3})?$/;

test('data: 366 days, no duplicate refs, sane text, well-formed refs', () => {
  assert.equal(verses.days.length, 366);
  assert.equal(verses.v, 1);
  assert.equal(verses.translation, 'BSB');
  assert.equal(verses.translationName, 'Berean Standard Bible');
  const refs = [...verses.days, ...Object.values(verses.special)].map((e) => e.ref);
  assert.equal(new Set(refs).size, refs.length);
  for (const e of [...verses.days, ...Object.values(verses.special)]) {
    assert.match(e.ref, REF_RE, e.ref);
    assert.ok(typeof e.text === 'string' && e.text.length > 0 && e.text.length < 400, `${e.ref} length`);
    assert.doesNotMatch(e.text, /<|>|\{|\}|\s{2}|^\s|\s$/, e.ref);
    assert.ok(Number.isInteger(e.chapter) && e.chapter > 0);
    assert.match(e.verses, /^\d+(-\d+)?$/);
    assert.ok(bookCode(e.book), `${e.book} has a USFM code`);
    const [a, b = a] = e.verses.split('-').map(Number);
    assert.ok(b >= a && b - a <= 2, `${e.ref} is at most 3 verses`);
    assert.equal(e.ref, `${e.book} ${e.chapter}:${e.verses.replace('-', '–')}`);
  }
});

test('data: json file, module and list agree; seasonal anchors', () => {
  const json = JSON.parse(readFileSync(new URL('../data/verses.json', import.meta.url), 'utf8'));
  assert.deepEqual(json, verses);
  assert.deepEqual(Object.keys(verses.special).sort(), ['easter', 'good-friday', 'palm-sunday', 'thanksgiving']);
  assert.equal(DAYS.length, 366);
  assert.deepEqual(Object.keys(SPECIAL).sort(), Object.keys(verses.special).sort());
  assert.equal(verses.days[0].ref, 'Lamentations 3:22–23');
  assert.equal(verses.days[slotOf('2024-12-24')].ref, 'Isaiah 9:6');
  assert.equal(verses.days[slotOf('2024-12-25')].ref, 'Luke 2:11');
  assert.match(verses.days[slotOf('2024-12-05')].ref, /^Isaiah 9:2$/);
});

test('slotOf uses a leap-year calendar', () => {
  assert.equal(slotOf('2026-01-01'), 0);
  assert.equal(slotOf('2024-02-29'), 59);
  assert.equal(slotOf('2026-02-28'), 58);
  assert.equal(slotOf('2026-03-01'), 60);
  assert.equal(slotOf('2024-03-01'), 60);
  assert.equal(slotOf('2026-12-31'), 365);
  assert.equal(slotOf('2026-12-31T23:59'), 365);
  assert.equal(slotOf(new Date(2026, 6, 4)), 185); // a Date uses its local calendar day
});

test('easter, palm sunday, good friday, thanksgiving', () => {
  assert.equal(easterSunday(2026), '2026-04-05');
  assert.equal(easterSunday(2027), '2027-03-28');
  assert.equal(easterSunday(2028), '2028-04-16');
  assert.equal(easterSunday(2025), '2025-04-20');
  assert.equal(thanksgiving(2026), '2026-11-26');
  assert.equal(thanksgiving(2025), '2025-11-27');
  assert.equal(thanksgiving(2027), '2027-11-25');
  assert.equal(specialKeyFor('2026-03-29'), 'palm-sunday');
  assert.equal(specialKeyFor('2026-04-03'), 'good-friday');
  assert.equal(specialKeyFor('2026-04-05'), 'easter');
  assert.equal(specialKeyFor('2026-11-26'), 'thanksgiving');
  assert.equal(specialKeyFor('2026-11-27'), null);
  assert.equal(specialKeyFor('2026-06-15'), null);
});

test('verseFor: specials override the day slot', () => {
  assert.equal(verseFor('2026-04-05', verses), verses.special.easter);
  assert.equal(verseFor('2026-04-03', verses), verses.special['good-friday']);
  assert.equal(verseFor('2026-03-29', verses), verses.special['palm-sunday']);
  assert.equal(verseFor('2026-11-26', verses), verses.special.thanksgiving);
  assert.equal(verseFor('2026-04-06', verses), verses.days[slotOf('2026-04-06')]);
  assert.equal(verseFor('2024-02-29', verses), verses.days[59]);
  assert.equal(verseFor('2026-05-05', null), null);
  assert.equal(verseFor('2026-05-05', {}), null);
  // a toy data set proves the override is by key, not by index
  const toy = { days: Array.from({ length: 366 }, (_, i) => ({ ref: `d${i}` })), special: { easter: { ref: 'E' } } };
  assert.equal(verseFor('2026-04-05', toy).ref, 'E');
  assert.equal(verseFor('2026-04-06', toy).ref, `d${slotOf('2026-04-06')}`);
});

test('link builders', () => {
  const one = { book: 'John', chapter: 3, verses: '16', ref: 'John 3:16' };
  const range = { book: '1 Corinthians', chapter: 13, verses: '4-5', ref: '1 Corinthians 13:4–5' };
  assert.equal(bibleAppUrl(one, 'NIV'), 'https://www.bible.com/bible/111/JHN.3.16.NIV');
  assert.equal(bibleAppUrl(range, 'ESV'), 'https://www.bible.com/bible/59/1CO.13.4-5.ESV');
  assert.equal(bibleAppUrl({ book: 'Psalm', chapter: 23, verses: '1' }, 'BSB'), 'https://www.bible.com/bible/3034/PSA.23.1.BSB');
  assert.equal(bibleAppUrl(one, 'KJV'), 'https://www.bible.com/bible/1/JHN.3.16.KJV');
  assert.equal(bibleAppUrl(one, 'CSB'), 'https://www.bible.com/bible/1713/JHN.3.16.CSB');
  assert.equal(bibleAppUrl(one, 'NLT'), 'https://www.bible.com/bible/116/JHN.3.16.NLT');
  assert.equal(bibleAppUrl(one, 'NKJV'), 'https://www.bible.com/bible/114/JHN.3.16.NKJV');
  assert.equal(gatewayUrl(one, 'ESV'), 'https://www.biblegateway.com/passage/?search=John%203%3A16&version=ESV');
  assert.equal(gatewayUrl(range, 'NIV'), 'https://www.biblegateway.com/passage/?search=1%20Corinthians%2013%3A4-5&version=NIV');
  assert.equal(readLink(one, { opener: 'app', translation: 'NIV' }), bibleAppUrl(one, 'NIV'));
  assert.equal(readLink(one, { opener: 'gateway', translation: 'ESV' }), gatewayUrl(one, 'ESV'));
  assert.equal(readLink(one), bibleAppUrl(one, 'NIV')); // defaults
  assert.equal(TRANSLATIONS.length, 7);
  assert.equal(bookCode('Song of Solomon'), 'SNG');
  assert.equal(bookCode('3 John'), '3JN');
  assert.equal(bookCode('Revelation'), 'REV');
  assert.equal(bookCode('Nope'), '');
  // every entry in the data has a working app link
  for (const e of verses.days) assert.match(bibleAppUrl(e, 'NIV'), /^https:\/\/www\.bible\.com\/bible\/111\/[1-3A-Z]{3}\.\d+\.\d+(-\d+)?\.NIV$/);
});

test('share and speech text', () => {
  const e = verses.special.easter;
  assert.equal(shareText(e), `“${e.text}” — ${e.ref} (BSB)`);
  assert.equal(spokenVerse(e), `today's verse, ${e.ref}: ${e.text}`);
});

test('verse settings: defaults, cleaning, store and setup link', () => {
  assert.deepEqual(normalizeVerseSettings(undefined), { enabled: true, opener: 'app', translation: 'NIV' });
  assert.deepEqual(normalizeVerseSettings({ enabled: false, opener: 'gateway', translation: 'esv' }), { enabled: false, opener: 'gateway', translation: 'ESV' });
  assert.deepEqual(normalizeVerseSettings({ opener: 'x', translation: 'MSG' }), { enabled: true, opener: 'app', translation: 'NIV' });
  assert.equal(cleanTranslation('nkjv'), 'NKJV');
  assert.deepEqual(DEFAULT_SETTINGS.verse, { enabled: true, opener: 'app', translation: 'NIV' });
  assert.deepEqual(normalizeSettings({}).verse, DEFAULT_SETTINGS.verse);
  assert.deepEqual(normalizeSettings({ verse: { translation: 'ESV' } }).verse, { enabled: true, opener: 'app', translation: 'ESV' });
  // the setup link carries them (and drops them when they are the defaults, to keep the link short)
  const s = normalizeSettings({ verse: { enabled: false, opener: 'gateway', translation: 'ESV' } });
  assert.deepEqual(pickPortable(s).verse, { enabled: false, opener: 'gateway', translation: 'ESV' });
  assert.equal(pickPortable(normalizeSettings({})).verse, undefined);
  assert.deepEqual(sanitizePortable({ verse: { enabled: 'yes', opener: '<b>', translation: 'ESV' } }).verse, { enabled: true, opener: 'app', translation: 'ESV' });
  const merged = applySetup(normalizeSettings({ verse: { translation: 'KJV' } }), { verse: { translation: 'NLT', opener: 'gateway' } });
  assert.deepEqual(merged.verse, { enabled: true, opener: 'gateway', translation: 'NLT' });
  assert.deepEqual(applySetup(normalizeSettings({ verse: { translation: 'KJV' } }), {}).verse, DEFAULT_SETTINGS.verse);
});

test('settings summary and place in the order', () => {
  const base = { home: null, calendar: { url: '' }, trip: {}, evening: {}, chores: [], ai: {}, theme: 'auto', units: 'imperial' };
  assert.equal(sectionSummaries(base)['set-verse'], 'on · niv');
  assert.equal(sectionSummaries({ ...base, verse: { enabled: true, translation: 'ESV' } })['set-verse'], 'on · esv');
  assert.equal(sectionSummaries({ ...base, verse: { enabled: false, translation: 'ESV' } })['set-verse'], 'off');
  assert.equal(SECTION_ORDER.indexOf('set-verse'), SECTION_ORDER.indexOf('set-plan') + 1);
});

test('verse card html: text, reference, links and the two actions', () => {
  const e = { ref: 'John 3:16', book: 'John', chapter: 3, verses: '16', text: 'For God so loved the world & gave.' };
  const html = verseCardHTML(e, { verse: { translation: 'ESV', opener: 'gateway' } });
  assert.match(html, /today's verse/);
  assert.match(html, /For God so loved the world &amp; gave\./);
  assert.match(html, /John 3:16/);
  assert.match(html, /href="https:\/\/www\.biblegateway\.com\/passage\/\?search=John%203%3A16&amp;version=ESV"/);
  assert.match(html, /target="_blank"/);
  assert.match(html, /read in context/);
  assert.match(html, /data-action="share-verse"/);
  assert.match(verseCardHTML(e, {}), /bible\.com\/bible\/111\/JHN\.3\.16\.NIV/);
});

test('install card rules', () => {
  const ok = { standalone: false, hasHome: true, hasPrompt: true, dismissed: false };
  assert.equal(installCardWanted(ok), true);
  assert.equal(installCardWanted({ ...ok, standalone: true }), false);
  assert.equal(installCardWanted({ ...ok, hasHome: false }), false);
  assert.equal(installCardWanted({ ...ok, hasPrompt: false }), false);
  assert.equal(installCardWanted({ ...ok, dismissed: true }), false);
  const now = 1_700_000_000_000;
  assert.equal(dismissedRecently(now - 29 * 86400000, now), true);
  assert.equal(dismissedRecently(now - INSTALL_DISMISS_MS - 1, now), false);
  assert.equal(dismissedRecently(NaN, now), false);
  assert.equal(dismissedRecently(0, now), false);
});

test('manifest has the four shortcuts with real icons', async () => {
  const { existsSync } = await import('node:fs');
  const m = JSON.parse(readFileSync(new URL('../manifest.webmanifest', import.meta.url), 'utf8'));
  assert.deepEqual(m.shortcuts.map((x) => x.url), ['./?jump=today', './?jump=plan', './?jump=day', './?open=settings']);
  for (const sc of m.shortcuts) for (const ic of sc.icons) assert.ok(existsSync(new URL(`../${ic.src}`, import.meta.url)), ic.src);
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.match(sw, /home-life-v10/);
  for (const f of ['./js/verse.js', './js/verses.js', './js/versecard.js', './icons/shortcut-today.png']) assert.ok(sw.includes(`'${f}'`), f);
});

test('data: no verse opens or closes a quotation it does not contain', () => {
  const all = [...verses.days, ...Object.values(verses.special)];
  const count = (t, re) => (t.match(re) || []).length;
  for (const e of all) {
    const t = e.text;
    const dOpen = count(t, /“/g); const dClose = count(t, /”/g);
    if (dOpen === 0 && dClose > 0) assert.ok(!t.endsWith('”'), `${e.ref} ends with an unmatched ”`);
    if (dClose === 0 && dOpen > 0) assert.ok(!t.startsWith('“'), `${e.ref} starts with an unmatched “`);
    const sOpen = count(t, /‘/g); const sClose = count(t, /(?<!\p{L})’|’(?!\p{L})/gu);
    if (sOpen === 0 && sClose > 0) assert.ok(!t.endsWith('’'), `${e.ref} ends with an unmatched ’`);
    if (sClose === 0 && sOpen > 0) assert.ok(!t.startsWith('‘'), `${e.ref} starts with an unmatched ‘`);
  }
});
