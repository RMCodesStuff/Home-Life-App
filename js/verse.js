// Daily verse: pure logic (no DOM, no storage). The verse list is in data/verses.json (js/verses.js is the same data as a module),
// generated from the Berean Standard Bible by tools/build-verses.mjs.
//
// A date maps to a slot in a LEAP-year calendar: Jan 1 = 0 ... Feb 29 = 59, Mar 1 = 60 ... Dec 31 = 365, so a month/day shows the same verse
// every year. Palm Sunday, Good Friday, Easter and US Thanksgiving use the `special` entries instead.

const DAYS_BEFORE_MONTH = [0, 31, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335]; // leap-year calendar

/** [y, m, d] from "YYYY-MM-DD..." or a Date (its local calendar day). null if unreadable. */
function ymd(date) {
  if (date instanceof Date) return Number.isNaN(date.getTime()) ? null : [date.getFullYear(), date.getMonth() + 1, date.getDate()];
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(date || ''));
  if (!m) return null;
  const y = +m[1]; const mo = +m[2]; const d = +m[3];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return [y, mo, d];
}

/** 0..365: the date's slot in a leap-year calendar (Feb 29 = 59). */
export function slotOf(date) {
  const p = ymd(date);
  if (!p) return 0;
  return DAYS_BEFORE_MONTH[p[1] - 1] + p[2] - 1;
}

/** Easter Sunday (Gregorian, "anonymous" computus) as "YYYY-MM-DD". */
export function easterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100); const c = year % 100;
  const d = Math.floor(b / 4); const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4); const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

const utcMs = (y, m, d) => Date.UTC(y, m - 1, d);
const fmt = (ms) => new Date(ms).toISOString().slice(0, 10);
const DAY = 86400000;

/** US Thanksgiving (4th Thursday of November) as "YYYY-MM-DD". */
export function thanksgiving(year) {
  const dow = new Date(utcMs(year, 11, 1)).getUTCDay(); // 0 = Sunday
  const firstThursday = 1 + ((4 - dow + 7) % 7);
  return `${year}-11-${String(firstThursday + 21).padStart(2, '0')}`;
}

/** 'palm-sunday' | 'good-friday' | 'easter' | 'thanksgiving' when the date is one of those days, else null. */
export function specialKeyFor(date) {
  const p = ymd(date);
  if (!p) return null;
  const key = `${p[0]}-${String(p[1]).padStart(2, '0')}-${String(p[2]).padStart(2, '0')}`;
  const easter = easterSunday(p[0]);
  const [ey, em, ed] = easter.split('-').map(Number);
  const e = utcMs(ey, em, ed);
  if (key === easter) return 'easter';
  if (key === fmt(e - 7 * DAY)) return 'palm-sunday';
  if (key === fmt(e - 2 * DAY)) return 'good-friday';
  if (key === thanksgiving(p[0])) return 'thanksgiving';
  return null;
}

/** The verse entry for a date ({ref, book, chapter, verses, text}); null when the data has no usable entry. Specials win. */
export function verseFor(date, data) {
  if (!data || !Array.isArray(data.days)) return null;
  const key = specialKeyFor(date);
  if (key && data.special && data.special[key]) return data.special[key];
  return data.days[slotOf(date)] || null;
}

// ---------- links ----------
export const TRANSLATIONS = [
  { code: 'NIV', id: 111, label: 'NIV' },
  { code: 'ESV', id: 59, label: 'ESV' },
  { code: 'NLT', id: 116, label: 'NLT' },
  { code: 'CSB', id: 1713, label: 'CSB' },
  { code: 'NKJV', id: 114, label: 'NKJV' },
  { code: 'KJV', id: 1, label: 'KJV' },
  { code: 'BSB', id: 3034, label: 'BSB' },
];
export const DEFAULT_TRANSLATION = 'NIV';
export const OPENERS = ['app', 'gateway'];

const USFM = {
  Genesis: 'GEN', Exodus: 'EXO', Leviticus: 'LEV', Numbers: 'NUM', Deuteronomy: 'DEU', Joshua: 'JOS', Judges: 'JDG', Ruth: 'RUT',
  '1 Samuel': '1SA', '2 Samuel': '2SA', '1 Kings': '1KI', '2 Kings': '2KI', '1 Chronicles': '1CH', '2 Chronicles': '2CH',
  Ezra: 'EZR', Nehemiah: 'NEH', Esther: 'EST', Job: 'JOB', Psalm: 'PSA', Psalms: 'PSA', Proverbs: 'PRO', Ecclesiastes: 'ECC',
  'Song of Solomon': 'SNG', Isaiah: 'ISA', Jeremiah: 'JER', Lamentations: 'LAM', Ezekiel: 'EZK', Daniel: 'DAN', Hosea: 'HOS',
  Joel: 'JOL', Amos: 'AMO', Obadiah: 'OBA', Jonah: 'JON', Micah: 'MIC', Nahum: 'NAM', Habakkuk: 'HAB', Zephaniah: 'ZEP',
  Haggai: 'HAG', Zechariah: 'ZEC', Malachi: 'MAL', Matthew: 'MAT', Mark: 'MRK', Luke: 'LUK', John: 'JHN', Acts: 'ACT',
  Romans: 'ROM', '1 Corinthians': '1CO', '2 Corinthians': '2CO', Galatians: 'GAL', Ephesians: 'EPH', Philippians: 'PHP',
  Colossians: 'COL', '1 Thessalonians': '1TH', '2 Thessalonians': '2TH', '1 Timothy': '1TI', '2 Timothy': '2TI', Titus: 'TIT',
  Philemon: 'PHM', Hebrews: 'HEB', James: 'JAS', '1 Peter': '1PE', '2 Peter': '2PE', '1 John': '1JN', '2 John': '2JN',
  '3 John': '3JN', Jude: 'JUD', Revelation: 'REV',
};
export const bookCode = (book) => USFM[book] || '';

const translationFor = (code) => TRANSLATIONS.find((t) => t.code === String(code || '').toUpperCase()) || TRANSLATIONS[0];
/** A saved value or anything else -> one of the supported codes (NIV when unknown). */
export const cleanTranslation = (code) => translationFor(code).code;
export const cleanOpener = (v) => (v === 'gateway' ? 'gateway' : 'app');

/** Bible app (YouVersion) link: https://www.bible.com/bible/<id>/<BOOK>.<ch>.<v>.<CODE>; ranges use v1-v2. */
export function bibleAppUrl(entry, translation = DEFAULT_TRANSLATION) {
  const t = translationFor(translation);
  const code = bookCode(entry.book);
  return `https://www.bible.com/bible/${t.id}/${code}.${entry.chapter}.${entry.verses}.${t.code}`;
}

/** Bible Gateway link: https://www.biblegateway.com/passage/?search=<ref>&version=<CODE>. */
export function gatewayUrl(entry, translation = DEFAULT_TRANSLATION) {
  const t = translationFor(translation);
  const ref = `${entry.book} ${entry.chapter}:${entry.verses}`;
  return `https://www.biblegateway.com/passage/?search=${encodeURIComponent(ref)}&version=${t.code}`;
}

/** The "read in context" link for the chosen opener ('app' | 'gateway') and translation. */
export function readLink(entry, { opener = 'app', translation = DEFAULT_TRANSLATION } = {}) {
  return opener === 'gateway' ? gatewayUrl(entry, translation) : bibleAppUrl(entry, translation);
}

/** Text for the share sheet / clipboard. */
export const shareText = (entry) => `“${entry.text}” — ${entry.ref} (BSB)`;

/** The sentence "read it to me" adds. */
export const spokenVerse = (entry) => `today's verse, ${entry.ref}: ${entry.text}`;

/** Normalizes the saved `verse` settings. Default: on, Bible app, NIV. */
export function normalizeVerseSettings(v) {
  const o = v && typeof v === 'object' ? v : {};
  return { enabled: o.enabled !== false, opener: cleanOpener(o.opener), translation: cleanTranslation(o.translation) };
}
