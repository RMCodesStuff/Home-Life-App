// The settings page: a plain menu that shows every current value, and one short page per thing.
// menuGroups is pure and tested; each section lives in its own module as {title, html, live, mount, click, change…}.
import { icon } from './icons.js';
import { searchCities, reverseGeocode, currentPosition, placeLabel } from './geo.js';
import { eveningStart } from './evening.js';
import { normalizeVerseSettings } from './verse.js';
import { loadPlan } from './plan.js';
import { esc } from './render.js';
import { GO, clockWords, preloadFiles } from './settings-base.js';
import { home, look, verse, evening } from './settings-you.js';
import { google, googleState } from './settings-google.js';
import { meals, rack, oura, claude } from './settings-connections.js';
import { calendars, chores, trips, extras, tripRows } from './settings2.js';
import { plan } from './plansettings.js';
import { devices, widget, install, keepInstallEvent } from './setupui.js';

export { clockWords, personalManifest } from './settings-base.js';

// ---------- city picker (also used by onboarding) ----------
export function mountCityPicker(root, { prefix, onPick, locate: withLocate = true, placeholder = 'search for a city, like springfield, il' }) {
  root.classList.add('city-picker');
  root.innerHTML = `
    <label class="vh" for="${prefix}-search">search for a city</label>
    <input id="${prefix}-search" data-k="${prefix}-search" type="search" placeholder="${esc(placeholder)}" autocomplete="off" spellcheck="false" enterkeyhint="search">
    <div class="results" id="${prefix}-results" role="listbox" aria-label="matching places"></div>
    <button class="btn loc-btn" type="button" id="${prefix}-locate"${withLocate ? '' : ' hidden'}>${icon('pin', { size: 16 })} use my current location</button>
    <p class="msg" id="${prefix}-msg" role="status"></p>`;
  const input = root.querySelector(`#${prefix}-search`);
  const results = root.querySelector(`#${prefix}-results`);
  const msg = root.querySelector(`#${prefix}-msg`);
  const locate = root.querySelector(`#${prefix}-locate`);
  let timer = null; let seq = 0;
  const tell = (text, err = false) => { msg.textContent = text; msg.classList.toggle('err', err); };

  async function run() {
    const q = input.value.trim();
    const my = ++seq;
    if (q.length < 2) { results.innerHTML = ''; tell(''); return; }
    tell('searching…');
    try {
      const list = await searchCities(q);
      if (my !== seq) return;
      tell(list.length ? '' : `no places match "${q}". try just the city name.`);
      results.innerHTML = list.map((p, i) => `<button type="button" role="option" data-i="${i}"><span>${esc(p.name)}</span><span class="r-region">${esc([p.region, p.countryCode === 'US' ? '' : p.country].filter(Boolean).join(', '))}</span></button>`).join('');
      results.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
        const p = list[+b.dataset.i];
        results.innerHTML = ''; input.value = placeLabel(p); tell('');
        onPick({ name: p.name, region: p.region, lat: p.lat, lon: p.lon, countryCode: p.countryCode, timezone: p.timezone });
      }));
    } catch {
      if (my === seq) tell("couldn't search right now. check your connection and try again.", true);
    }
  }
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 300); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); clearTimeout(timer); run(); }
    if (e.key === 'ArrowDown') { const b = results.querySelector('button'); if (b) { e.preventDefault(); b.focus(); } }
  });
  locate.addEventListener('click', async () => {
    tell('finding you…'); locate.disabled = true;
    try {
      const pos = await currentPosition();
      const where = await reverseGeocode(pos.lat, pos.lon);
      tell('');
      onPick({ name: (where && where.city) || 'my location', region: (where && where.region) || '', lat: +pos.lat.toFixed(4), lon: +pos.lon.toFixed(4), countryCode: (where && where.countryCode) || '' });
    } catch (e) {
      if (e && e.code === 'denied') tell("location is blocked for this site. allow it in your browser's site settings, or search for your city instead.", true);
      else if (e && e.code === 'unsupported') tell("this browser can't share your location. search for your city instead.", true);
      else tell("couldn't get your location. search for your city instead.", true);
    } finally { locate.disabled = false; }
  });
}

/** Plain words for the v3 features that failed (normal states like "disabled" or "too close" say nothing). Pure. */
export function bridgeProblems(x) {
  if (!x) return [];
  const out = [];
  const b = x.briefing;
  if (b && !b.ok && b.error !== 'disabled') {
    out.push(b.error === 'not_found' ? 'rundown: no file yet (the daily run writes one each morning)'
      : b.error === 'too_big' ? 'rundown: the file is too big to read'
        : b.error === 'bad_json' ? "rundown: the file isn't valid json" : `rundown: ${b.error}`);
  }
  const bd = x.birthdays;
  if (bd && !bd.ok && bd.error !== 'disabled') out.push(`birthdays: ${bd.error}`);
  const p = x.parks;
  if (p && !p.ok && p.error !== 'disabled') out.push(p.error === 'themeparks unavailable' ? 'park hours: themeparks.wiki is unavailable right now' : `park hours: ${p.error}`);
  const t = x.tripDrive;
  if (t && !t.ok && !['disabled', 'too_close'].includes(t.error)) {
    out.push(t.error === 'no_route' ? 'trip drive: no driving route found' : t.error === 'bad_params' || t.error === 'no_origin' ? "trip drive: the request was incomplete, it'll try again" : `trip drive: ${t.error}`);
  }
  return out;
}

// ---------- menu (pure) ----------
const SECTIONS = { home, look, verse, evening, google, meals, rack, oura, claude, calendars, chores, trips, plan, extras, devices, widget, install };
const GROUPS = [
  ['you', ['home', 'look', 'verse', 'evening']],
  ['connections', ['google', 'meals', 'rack', 'oura', 'claude']],
  ['your stuff', ['calendars', 'chores', 'trips', 'plan', 'extras']],
  ['devices', ['devices', 'widget', 'install']],
];
/** Ids older links and shortcuts may still use. */
const OLD_IDS = { calendar: 'google', workout: 'rack', trip: 'trips', cals: 'calendars', phoenix: 'extras', ai: 'claude', display: 'look' };
export const sectionId = (id) => { const x = OLD_IDS[id] || id; return Object.hasOwn(SECTIONS, x) ? x : ''; };

const GOOGLE_WORDS = { none: 'not connected', key: "key doesn't match", link: 'not working', script: 'not working', slow: 'not answering', update: 'out of date', ok: 'connected' };

function choresValue(list) {
  if (!list.length) return 'none';
  const names = list.map((c) => c.name).join(', ');
  return list.length <= 2 && names.length <= 24 ? names : `${list.length} chores`;
}

/**
 * The menu as data: [{title, items: [{id, label, value, bad}]}]. `status` is the app's getStatus() plus `plan`
 * (the trip plan on this device, or null). Pure.
 */
export function menuGroups(settings, status = {}) {
  const s = settings;
  const v = {};
  v.home = s.home ? String(s.home.name || '').toLowerCase() : 'not set';
  v.look = `${s.theme || 'auto'} · ${s.units === 'metric' ? '°C' : '°F'}`;
  const verseOn = normalizeVerseSettings(s.verse);
  v.verse = verseOn.enabled ? `on · ${verseOn.translation.toLowerCase()}` : 'off';
  v.evening = s.evening && s.evening.enabled === false ? 'off' : `from ${clockWords(eveningStart(s.evening || {}))}`;
  const g = googleState(s, status);
  v.google = GOOGLE_WORDS[g];
  v.meals = status.meals && status.meals.connected ? 'connected' : 'not connected';
  const r = status.rack || {};
  v.rack = r.connected ? 'connected' : r.updatedAt ? 'on this device' : 'not connected';
  v.oura = status.oura && status.oura.data && status.oura.data.ok ? 'connected' : 'not connected';
  v.claude = s.ai && s.ai.enabled && s.ai.key ? 'on' : 'off';
  const cals = status.calendars || [];
  v.calendars = cals.length ? `${cals.filter((c) => c.show).length} shown` : 'none yet';
  v.chores = choresValue(s.chores || []);
  const manual = s.trip && s.trip.manual;
  const trip = tripRows(s, status).shown[0] || (manual && manual.returnDate >= (status.today || '') ? manual : null);
  v.trips = trip ? String(trip.city).toLowerCase() : 'none';
  v.plan = status.plan ? String(status.plan.title || 'trip plan').toLowerCase() : 'none';
  const ph = s.phoenix || {};
  v.extras = (ph.power && ph.power.enabled) || (ph.watering && ph.watering.enabled) ? 'on' : 'off';
  v.devices = 'link or qr code';
  v.widget = 'set it up';
  v.install = status.installed ? 'on this phone' : 'add it';
  return GROUPS.map(([title, ids]) => ({
    title,
    items: ids.map((id) => ({ id, label: SECTIONS[id].title, value: v[id], bad: id === 'google' && !['ok', 'none'].includes(g) })),
  }));
}

const broken = (status) => (status.issues || []).filter((i) => i.level === 'broken');

function menuHTML(c, current) {
  const st = c.st;
  let p = null; try { p = loadPlan() || null; } catch { /* no plan */ }
  const notices = broken(st).map((i) => `<section class="card"><div class="notice">${icon('alert', { size: 20 })}<div>${esc(i.text)}${i.button ? `<br><a class="btn btn-accent" data-k="fix-${esc(i.id)}" href="#settings/${esc(i.button.section)}">${esc(i.button.label)}</a>` : ''}</div></div></section>`).join('');
  return `${isWide() ? '' : '<h1 class="vh">settings</h1>'}${notices}` + menuGroups(c.s, { ...st, plan: p }).map((g) => `<h2 class="group">${g.title}</h2><nav class="card list" aria-label="${g.title}">${g.items.map((i) => `<a class="li" data-k="row-${i.id}" href="#settings/${i.id}"${i.id === current ? ' aria-current="page"' : ''}>${i.label}<span class="v${i.bad ? ' bad' : ''}">${esc(i.value)}</span>${GO}</a>`).join('')}</nav>`).join('');
}

// ---------- the page ----------
let root = null;
let api = null; // {getSettings, save(settings, kind), getStatus, reload, go}
let asked = ''; // the section in the address
let shown = null; // the section on screen ('' = the menu alone)
let wideNow = false;
let memo = null;

const wideQuery = () => (globalThis.matchMedia ? globalThis.matchMedia('(min-width: 960px)') : null);
const isWide = () => { const q = wideQuery(); return !!(q && q.matches); };

export const settingsTitle = (section) => (isWide() || !SECTIONS[sectionId(section)] ? 'settings' : SECTIONS[sectionId(section)].title);

const ctx = {
  get s() { return api.getSettings(); },
  get st() { return api.getStatus ? api.getStatus() : {}; },
  get api() { return api; },
  get memo() { return memo; },
  get root() { return root.querySelector('.sec-col'); },
  repaint: (force) => paint(force),
  picker: mountCityPicker,
  problems: bridgeProblems,
  focusTitle: () => { const h = root.querySelector('[data-title]'); if (h) h.focus({ preventScroll: true }); },
};

/** Puts new markup in a live area, leaving a field someone is typing in alone and keeping focus where it was. */
function patch(el, html, force) {
  if (el.shownHTML === html) return;
  const a = document.activeElement;
  const inside = !!a && el.contains(a);
  if (!force && inside && a.matches('input:not([type="checkbox"]):not([type="radio"]), select, textarea')) return;
  const key = inside ? a.dataset.k : '';
  el.innerHTML = html;
  el.shownHTML = html;
  if (key) { const again = el.querySelector(`[data-k="${CSS.escape(key)}"]`); if (again) again.focus({ preventScroll: true }); }
}

function paint(force = false) {
  if (!root || !api || shown === null) return;
  const menu = root.querySelector('.menu-col');
  if (menu) patch(menu, menuHTML(ctx, shown), force);
  const sec = SECTIONS[shown];
  if (!sec || !sec.live) return;
  for (const [name, fn] of Object.entries(sec.live)) {
    const el = ctx.root.querySelector(`[data-live="${name}"]`);
    if (el) patch(el, fn(ctx), force);
  }
}

function build(id) {
  shown = id;
  wideNow = isWide();
  memo = { open: new Set() };
  const sec = SECTIONS[id];
  const body = sec ? `<div class="sec-col" data-section="${id}"><h1 class="vh" tabindex="-1" data-title>${sec.title}</h1></div>` : '';
  root.innerHTML = wideNow ? `<div class="cols menu"><div class="menu-col"></div>${body}</div>` : body || '<div class="menu-col"></div>';
  if (sec) {
    ctx.root.insertAdjacentHTML('beforeend', sec.html(ctx));
    if (sec.mount) sec.mount(ctx);
  }
  paint(true);
}

export function showSettings(section = '') {
  if (!root) return;
  preloadFiles();
  asked = sectionId(section);
  const wide = isWide();
  const first = broken(ctx.st)[0];
  const id = asked || (wide ? (first && first.button ? first.button.section : 'home') : '');
  const from = shown;
  if (id === shown && wide === wideNow) { paint(); return; }
  build(id);
  // a step the person took: focus follows it (into the section, or back to the row they came from)
  if (from !== null && asked) ctx.focusTitle();
  else if (from && !asked) { const row = root.querySelector(`[data-k="row-${from}"]`); if (row) row.focus({ preventScroll: true }); }
}

/** Updates values and status lines only; called on every refresh. */
export function refreshStatus() { paint(); }

/** A key (and maybe a url) from a link, for the google section's connect card (only when that section is on screen). */
export function connectInSettings(link) { if (root && api && shown === 'google') google.connect(ctx, link); }

/** Rebuilds from the current settings (after a setup link replaced them). */
export function rebuildSettings() { if (root && api && shown !== null) build(shown); }

export function setInstallPrompt(e) { keepInstallEvent(e); paint(); }

export function initSettings(el, options) {
  root = el;
  api = options;
  shown = null;

  const to = (name, e) => { const sec = SECTIONS[shown]; if (sec && sec[name] && ctx.root.contains(e.target)) sec[name](e, ctx); };
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    const sec = SECTIONS[shown];
    if (!b || !sec || !ctx.root.contains(b)) return;
    if (b.dataset.fold) {
      const k = b.dataset.fold;
      if (!memo.open.delete(k)) memo.open.add(k);
      const body = ctx.root.querySelector(`[data-fold-body="${CSS.escape(k)}"]`);
      b.setAttribute('aria-expanded', String(memo.open.has(k)));
      body.hidden = !memo.open.has(k);
      if (b.closest('[data-live]')) paint(true);
    } else if ((b.dataset.act || b.dataset.preset) && sec.click) sec.click(b, ctx);
  });
  root.addEventListener('change', (e) => {
    const key = e.target.dataset && e.target.dataset.show;
    if (key) {
      const s = api.getSettings(); s.show[key] = e.target.checked; api.save(s, 'show');
      paint();
      return;
    }
    to('change', e);
  });
  root.addEventListener('paste', (e) => to('paste', e));
  root.addEventListener('keydown', (e) => to('keydown', e));
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || root.hidden || !asked || document.querySelector('dialog[open]')) return;
    if (e.target.matches && e.target.matches('input[type="search"]') && e.target.value) return;
    e.preventDefault();
    api.go('settings', '', { back: true });
  });
  // the confirm sheets change things without the app telling us; look again once one is closed
  new MutationObserver((list) => { if (list.some((m) => [...m.removedNodes].some((n) => n.nodeName === 'DIALOG'))) paint(); }).observe(document.body, { childList: true });
  const q = wideQuery();
  if (q && q.addEventListener) q.addEventListener('change', () => { if (shown !== null) showSettings(asked); });
}

